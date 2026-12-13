import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PriorityTokenResponse } from '@so/contracts';
import type { PriorityTokenSource } from '@so/domain';
import { priorityTokens, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { tokenExpiry } from '@so/domain';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import type { TxScope } from '../db/transaction';
import { PushSenderService } from '../push/push-sender.service';
import { PriorityTokenError } from './priority-token.errors';
import { safeError } from '../infra/safe-error';

/**
 * O13 — earning, listing and aiming priority tokens. Consuming lives in the
 * offer module (it is a publish concern and needs the reservation create flow).
 */
@Injectable()
export class PriorityTokenService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly pushSender: PushSenderService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PriorityTokenService.name);
  }

  /**
   * Mint a token for a wronged buyer — insert-first on the source-reservation
   * ledger, so cron re-runs / retried resolves can never mint twice from one
   * wrong. Notifies (PRIORITY_EARNED) only when a row was actually created —
   * after commit when the caller passes its transaction scope. Never throws:
   * earning is a bonus, it must not sink the business flow around it.
   */
  async earn(
    buyerId: string,
    source: PriorityTokenSource,
    sourceReservationId: string,
    now: Date = new Date(),
    // Callers holding an open transaction pass its scope: the FK check on the
    // source reservation must not wait on that very transaction.
    scope?: TxScope,
  ): Promise<void> {
    try {
      const [created] = await (scope?.tx ?? this.db)
        .insert(priorityTokens)
        .values({
          buyerId,
          source,
          sourceReservationId,
          expiresAt: tokenExpiry(now),
        })
        .onConflictDoNothing()
        .returning({ id: priorityTokens.id });
      if (!created) return;
      this.logger.info(
        {
          op: 'tokenEarn',
          tokenId: created.id,
          buyerId,
          source,
          sourceReservationId,
        },
        'priority token earned',
      );
      const notify = () =>
        this.pushSender.notifyBuyer(buyerId, 'PRIORITY_EARNED', created.id, {});
      if (scope) scope.afterCommit.defer(notify);
      else await notify();
    } catch (error) {
      this.logger.error(
        {
          op: 'tokenEarn',
          buyerId,
          sourceReservationId,
          error: safeError(error),
        },
        'priority token earn failed — business flow continues',
      );
    }
  }

  /** The buyer's LIVE tokens (unconsumed, unexpired), newest first. */
  async listMine(
    buyerId: string,
    now: Date = new Date(),
  ): Promise<PriorityTokenResponse[]> {
    const rows = await this.db
      .select({
        id: priorityTokens.id,
        source: priorityTokens.source,
        expiresAt: priorityTokens.expiresAt,
        targetVenueId: priorityTokens.targetVenueId,
        targetVenueName: venues.name,
      })
      .from(priorityTokens)
      .leftJoin(venues, eq(priorityTokens.targetVenueId, venues.id))
      .where(this.liveWhere(buyerId, now))
      .orderBy(desc(priorityTokens.id));
    return rows.map((row) => ({
      id: row.id,
      source: row.source,
      expiresAt: row.expiresAt,
      target:
        row.targetVenueId && row.targetVenueName
          ? { venueId: row.targetVenueId, venueName: row.targetVenueName }
          : null,
    }));
  }

  /** Aim (or re-aim) a token: next publish of this venue auto-reserves. */
  async arm(
    buyerId: string,
    tokenId: string,
    venueId: string,
    now: Date = new Date(),
  ): Promise<PriorityTokenResponse[]> {
    await this.assertUsable(buyerId, tokenId, now);
    // The venue must exist and be live — checked in the query (404, not 403).
    const [venue] = await this.db
      .select({ id: venues.id })
      .from(venues)
      .where(and(eq(venues.id, venueId), notDeleted(venues)));
    if (!venue) throw new NotFoundException();
    await this.db
      .update(priorityTokens)
      .set({ targetVenueId: venueId, armedAt: now, updatedAt: now })
      .where(eq(priorityTokens.id, tokenId));
    this.logger.info(
      { op: 'tokenArm', tokenId, venueId },
      'priority token aimed',
    );
    return this.listMine(buyerId, now);
  }

  /** Un-aim a token (it stays earned and spendable elsewhere). */
  async disarm(
    buyerId: string,
    tokenId: string,
    now: Date = new Date(),
  ): Promise<PriorityTokenResponse[]> {
    await this.assertUsable(buyerId, tokenId, now);
    await this.db
      .update(priorityTokens)
      .set({ targetVenueId: null, armedAt: null, updatedAt: now })
      .where(eq(priorityTokens.id, tokenId));
    this.logger.info({ op: 'tokenDisarm', tokenId }, 'priority token un-aimed');
    return this.listMine(buyerId, now);
  }

  private liveWhere(buyerId: string, now: Date) {
    return and(
      eq(priorityTokens.buyerId, buyerId),
      notDeleted(priorityTokens),
      isNull(priorityTokens.consumedReservationId),
      gt(priorityTokens.expiresAt, now),
    );
  }

  /** Own + live, or 404 (foreign) / 409 (dead: consumed or expired). */
  private async assertUsable(
    buyerId: string,
    tokenId: string,
    now: Date,
  ): Promise<void> {
    const [token] = await this.db
      .select({
        consumedReservationId: priorityTokens.consumedReservationId,
        expiresAt: priorityTokens.expiresAt,
      })
      .from(priorityTokens)
      .where(
        and(
          eq(priorityTokens.id, tokenId),
          eq(priorityTokens.buyerId, buyerId),
          notDeleted(priorityTokens),
        ),
      );
    if (!token) throw new NotFoundException();
    if (
      token.consumedReservationId !== null ||
      token.expiresAt.getTime() <= now.getTime()
    ) {
      throw new PriorityTokenError('UNAVAILABLE');
    }
  }
}
