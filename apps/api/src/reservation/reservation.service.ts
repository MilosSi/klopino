import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  dailyOffers,
  reservationEvents,
  reservations,
  venues,
} from '@so/db/schema';
import {
  assertNever,
  autoCloseCutoff,
  type ReservationEvent,
  type ReservationEventActor,
  type ReservationStatus,
  transition,
  earnsTokenOnVenueCancel,
} from '@so/domain';
import { and, eq, lt } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { PriorityTokenService } from '../priority-token/priority-token.service';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { inTransaction, type TxScope } from '../db/transaction';
import { type DbExecutor } from '@so/db/client';
import { PushSenderService } from '../push/push-sender.service';
import { applyEffects } from './apply-effects';
import { createReservationTx } from './create';
import { loadReservation } from './load-state';

/**
 * The append-only event row carries a payload only where there's meaningful
 * detail beyond the event type itself — currently just VENUE_CANCEL's reason
 * (feeds the reliability score / audit trail). `undefined` elsewhere
 * leaves the jsonb column null. Exhaustive like `actorFor`: a future
 * payload-carrying event must break compilation here, never silently write
 * a null payload into the legal audit record.
 */
function eventPayload(
  event: ReservationEvent,
): Record<string, unknown> | undefined {
  switch (event.type) {
    case 'VENUE_CANCEL':
      return { reason: event.reason, note: event.note ?? null };
    case 'CANCEL':
    case 'VENUE_CONFIRM':
    case 'BUYER_SWIPE':
    case 'VENUE_NO_SHOW':
    case 'AUTO_CLOSE':
    case 'DISPUTE_AUTO_RESOLVE':
    case 'DISPUTE_RESOLVE_BUYER':
    case 'DISPUTE_RESOLVE_VENUE':
    case 'DISPUTE_OVERRIDE_BUYER':
    case 'DISPUTE_OVERRIDE_VENUE':
    case 'ADMIN_CANCEL':
      return undefined;
    default:
      return assertNever(event);
  }
}

function actorFor(event: ReservationEvent): ReservationEventActor {
  switch (event.type) {
    case 'CANCEL':
    case 'BUYER_SWIPE':
      return 'BUYER';
    case 'VENUE_CONFIRM':
    case 'VENUE_NO_SHOW':
    case 'VENUE_CANCEL':
      return 'VENUE';
    case 'AUTO_CLOSE':
      return 'CRON';
    case 'DISPUTE_AUTO_RESOLVE':
      return 'BUYER';
    case 'DISPUTE_RESOLVE_BUYER':
    case 'DISPUTE_RESOLVE_VENUE':
    case 'DISPUTE_OVERRIDE_BUYER':
    case 'DISPUTE_OVERRIDE_VENUE':
    case 'ADMIN_CANCEL':
      return 'ADMIN';
    default:
      return assertNever(event);
  }
}

@Injectable()
export class ReservationService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly pushSender: PushSenderService,
    private readonly priorityTokens: PriorityTokenService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ReservationService.name);
  }

  /**
   * Auto-close (O8): a reservation still RESERVED past its no-show deadline
   * (windowEnd + 60min) defaults to sold — silence = collection. Each one is
   * driven through `apply(AUTO_CLOSE)` in its own transaction; that transition
   * is idempotent (non-RESERVED ⇒ no-op), so a rerun never double-bills, and the
   * query only picks RESERVED rows so reruns shrink the work to nothing.
   */
  async autoCloseDue(now: Date = new Date()): Promise<{ closed: number }> {
    // Filter in SQL (status index + windowEnd) rather than scanning every
    // RESERVED row: due ⟺ windowEndUtc < now − 60min (inverse of noShowDeadline).
    const due = await this.db
      .select({ id: reservations.id })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .where(
        and(
          eq(reservations.status, 'RESERVED'),
          lt(dailyOffers.windowEndUtc, autoCloseCutoff(now)),
        ),
      );
    this.logger.info({ due: due.length }, 'auto-close started');

    let closed = 0;
    for (const r of due) {
      const { status } = await this.apply(r.id, { type: 'AUTO_CLOSE' }, now);
      if (status === 'AUTO_CLOSED') {
        closed += 1;
      }
    }

    this.logger.info({ closed }, 'auto-close finished');
    return { closed };
  }

  /**
   * Create a reservation (RESERVE). One transaction: serialize the buyer/venue/
   * day slot, enforce O11 + ban, atomically take a bag, insert with a unique
   * pickup code, append the event. RESERVE is creation, not a `transition()`.
   */
  async create(
    input: { buyerId: string; dailyOfferId: string },
    now: Date = new Date(),
  ): Promise<typeof reservations.$inferSelect> {
    return this.db.transaction((tx) =>
      createReservationTx(tx, {
        buyerId: input.buyerId,
        dailyOfferId: input.dailyOfferId,
        now,
      }),
    );
  }

  /**
   * Drive a reservation through the domain state machine. The whole step —
   * decide (transition), apply effects, write the new status, append the event
   * log — commits in one transaction. A re-delivered event (transition reports
   * a replay) writes nothing and sends nothing.
   *
   * Callers that already hold a transaction (closing a day, a dispute
   * decision) pass its scope so the step joins it; buyer notifications are
   * deferred until that transaction commits, so a rollback never notifies.
   * `actor` overrides event-log attribution where the event type's default is
   * wrong (an admin terminating a chain cancels with VENUE_CANCEL, but the
   * record must say ADMIN did it).
   */
  async apply(
    reservationId: string,
    event: ReservationEvent,
    now: Date = new Date(),
    scope?: TxScope,
    actor?: ReservationEventActor,
  ): Promise<{ status: ReservationStatus }> {
    if (!scope) {
      return inTransaction(this.db, (own) =>
        this.apply(reservationId, event, now, own, actor),
      );
    }
    const result = await this.applyWithin(
      scope.tx,
      reservationId,
      event,
      now,
      actor,
    );
    if (!result.replay) {
      scope.afterCommit.defer(() =>
        this.firePush(reservationId, event, result.status),
      );
      await this.earnTokenIfLateVenueCancel(
        reservationId,
        event,
        result.status,
        now,
        scope,
      );
    }
    return { status: result.status };
  }

  /** S4/S9 buyer-side pushes for venue-initiated outcomes. Never throws. */
  private async firePush(
    reservationId: string,
    event: ReservationEvent,
    status: ReservationStatus,
  ): Promise<void> {
    const kind =
      event.type === 'VENUE_NO_SHOW' && status === 'NO_SHOW'
        ? ('NO_SHOW_QUESTION' as const)
        : event.type === 'VENUE_CANCEL' && status === 'CANCELLED_BY_VENUE'
          ? ('VENUE_CANCELLED' as const)
          : null;
    if (!kind) return;
    const [row] = await this.db
      .select({ buyerId: reservations.buyerId, venueName: venues.name })
      .from(reservations)
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(eq(reservations.id, reservationId));
    if (!row) return;
    await this.pushSender.notifyBuyer(row.buyerId, kind, reservationId, {
      venue: row.venueName,
    });
  }

  /**
   * A venue cancelling after the buyer's own cancel cutoff earns the buyer a
   * priority token. The token is written inside the same transaction (its FK
   * check on the just-updated reservation would otherwise wait on it), so a
   * rollback takes it back too. Never throws.
   */
  private async earnTokenIfLateVenueCancel(
    reservationId: string,
    event: ReservationEvent,
    status: ReservationStatus,
    now: Date,
    scope: TxScope,
  ): Promise<void> {
    if (event.type !== 'VENUE_CANCEL' || status !== 'CANCELLED_BY_VENUE')
      return;
    const [row] = await scope.tx
      .select({
        buyerId: reservations.buyerId,
        windowStartUtc: dailyOffers.windowStartUtc,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .where(eq(reservations.id, reservationId));
    if (!row || !earnsTokenOnVenueCancel(row.windowStartUtc, now)) return;
    await this.priorityTokens.earn(
      row.buyerId,
      'LATE_VENUE_CANCEL',
      reservationId,
      now,
      scope,
    );
  }

  private async applyWithin(
    tx: DbExecutor,
    reservationId: string,
    event: ReservationEvent,
    now: Date,
    actor?: ReservationEventActor,
  ): Promise<{ status: ReservationStatus; replay: boolean }> {
    const loaded = await loadReservation(tx, reservationId, now);
    if (!loaded) {
      throw new NotFoundException();
    }

    const result = transition(loaded.state, event, { now });
    if (result.replay) {
      // Operational signal only: the business record already holds this event.
      this.logger.warn(
        { reservationId, event: event.type, status: result.status },
        'duplicate reservation event suppressed',
      );
      return { status: result.status, replay: true };
    }

    await applyEffects(
      tx,
      {
        reservationId,
        venueId: loaded.venueId,
        buyerId: loaded.buyerId,
        dailyOfferId: loaded.dailyOfferId,
        bagFee: loaded.bagFee,
        feeModel: loaded.feeModel,
        price: loaded.price,
        trialEndsAt: loaded.trialEndsAt,
        bagAt: loaded.state.windowStartUtc,
        now,
        logger: this.logger,
      },
      result.effects,
    );

    await tx
      .update(reservations)
      .set({ status: result.status })
      .where(eq(reservations.id, reservationId));

    const eventActor = actor ?? actorFor(event);
    await tx.insert(reservationEvents).values({
      reservationId,
      event: event.type,
      actor: eventActor,
      payload: eventPayload(event),
    });
    this.logger.info(
      {
        reservationId,
        event: event.type,
        from: loaded.state.status,
        to: result.status,
        actor: eventActor,
      },
      'reservation transition',
    );

    return { status: result.status, replay: false };
  }
}
