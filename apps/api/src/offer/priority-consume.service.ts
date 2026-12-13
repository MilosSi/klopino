import { Inject, Injectable } from '@nestjs/common';
import { priorityTokens, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, asc, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { PushSenderService } from '../push/push-sender.service';
import { ReservationCreateError } from '../reservation/errors';
import { ReservationService } from '../reservation/reservation.service';
import { safeError } from '../infra/safe-error';

/**
 * O13 consume: when a venue's offer goes live, armed tokens auto-reserve FIFO
 * (by aim time) BEFORE followers are notified — through the NORMAL create flow,
 * so O11, ban, verified-email, sold-out and the event log all hold unchanged.
 * A refused create leaves the token armed (expiry is the only reaper); a
 * publish must never sink on token trouble.
 */
@Injectable()
export class PriorityConsumeService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reservationSvc: ReservationService,
    private readonly pushSender: PushSenderService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PriorityConsumeService.name);
  }

  async consumeForPublish(
    venueId: string,
    dailyOfferId: string,
    now: Date = new Date(),
  ): Promise<{ reserved: number }> {
    const armed = await this.db
      .select({ id: priorityTokens.id, buyerId: priorityTokens.buyerId })
      .from(priorityTokens)
      .where(
        and(
          eq(priorityTokens.targetVenueId, venueId),
          isNotNull(priorityTokens.armedAt),
          isNull(priorityTokens.consumedReservationId),
          gt(priorityTokens.expiresAt, now),
          notDeleted(priorityTokens),
        ),
      )
      .orderBy(asc(priorityTokens.armedAt), asc(priorityTokens.id));
    if (armed.length === 0) return { reserved: 0 };

    const [venue] = await this.db
      .select({ name: venues.name })
      .from(venues)
      .where(eq(venues.id, venueId));

    let reserved = 0;
    for (const token of armed) {
      try {
        const row = await this.reservationSvc.create(
          { buyerId: token.buyerId, dailyOfferId },
          now,
        );
        await this.db
          .update(priorityTokens)
          .set({ consumedReservationId: row.id, updatedAt: now })
          .where(eq(priorityTokens.id, token.id));
        reserved += 1;
        this.logger.info(
          {
            op: 'tokenConsume',
            tokenId: token.id,
            reservationId: row.id,
            venueId,
          },
          'priority token consumed at publish',
        );
        await this.pushSender.notifyBuyer(
          token.buyerId,
          'PRIORITY_RESERVED',
          row.id,
          {
            venue: venue?.name ?? '',
            code: row.code,
          },
        );
      } catch (error) {
        if (error instanceof ReservationCreateError) {
          // Refused by the normal rules — the token survives, armed.
          this.logger.info(
            { op: 'tokenConsume', tokenId: token.id, code: error.code },
            'priority token left armed (create refused)',
          );
          if (error.reason === 'SOLD_OUT') break;
          continue;
        }
        this.logger.error(
          { op: 'tokenConsume', tokenId: token.id, error: safeError(error) },
          'priority consume failed — publish continues',
        );
      }
    }
    return { reserved };
  }
}
