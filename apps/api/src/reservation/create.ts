import { randomInt } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { type DbExecutor } from '@so/db/client';
import { decrementBag } from '@so/db/inventory';
import {
  buyers,
  dailyOffers,
  reservationEvents,
  reservations,
  venues,
} from '@so/db/schema';
import {
  checkCanReserve,
  isBuyerBanned,
  reserveOpen,
  STATUSES_FREEING_DAILY_SLOT,
  venueServes,
} from '@so/domain';
import { and, count, eq, notInArray, sql } from 'drizzle-orm';
import { VenueLifecycleError } from '../venue/venue-lifecycle.errors';
import { ReservationCreateError } from './errors';

// 4-digit pickup code space; collisions per (venue, date) are resolved by the
// unique index + retry, never an in-app uniqueness read.
const CODE_RETRY_LIMIT = 10;

function generateCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

export interface CreateReservationInput {
  readonly buyerId: string;
  readonly dailyOfferId: string;
  readonly now: Date;
}

type ReservationRow = typeof reservations.$inferSelect;

/**
 * Create a RESERVED reservation inside the caller's transaction:
 *   serialize (advisory lock) → O11 + ban guard → atomic decrement →
 *   insert with a unique code (retry on collision) → append the event.
 * Every business failure throws a typed {@link ReservationCreateError}; the
 * whole step is atomic, so any throw rolls back the decrement.
 */
export async function createReservationTx(
  db: DbExecutor,
  input: CreateReservationInput,
): Promise<ReservationRow> {
  const [offer] = await db
    .select({
      venueId: dailyOffers.venueId,
      date: dailyOffers.date,
      status: dailyOffers.status,
      windowEndUtc: dailyOffers.windowEndUtc,
      venueStatus: venues.status,
      venueDeactivated: venues.deactivated,
    })
    .from(dailyOffers)
    .innerJoin(venues, eq(dailyOffers.venueId, venues.id))
    .where(eq(dailyOffers.id, input.dailyOfferId));
  if (!offer) {
    throw new NotFoundException();
  }
  if (offer.status !== 'PUBLISHED') {
    throw new ReservationCreateError('OFFER_UNAVAILABLE');
  }
  // S8: the bag stays on offer until the END of the pickup window — a reserve
  // after that would be uncollectable by design (rule in @so/domain).
  if (!reserveOpen(offer.windowEndUtc, input.now)) {
    throw new ReservationCreateError('OFFER_UNAVAILABLE');
  }
  // Serve-gate: a SUSPENDED/TERMINATED or owner-deactivated venue cannot
  // accept reservations, checked before the atomic decrement so no bag is
  // taken. ONBOARDING and ACTIVE serve; a publishing PAUSE also serves (it is
  // forward-looking only).
  if (
    !venueServes({
      status: offer.venueStatus,
      deactivated: offer.venueDeactivated,
    })
  ) {
    throw new VenueLifecycleError('VENUE_NOT_SERVING');
  }

  // Serialize concurrent reserves on the contended dimension (buyer+venue+day)
  // so the O11 count below cannot race two requests past the limit. The xact
  // advisory lock auto-releases on commit/rollback and blocks only this key.
  const lockKey = `${input.buyerId}:${offer.venueId}:${offer.date}`;
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);

  // FOR SHARE: a concurrent admin ban (`UPDATE buyers` + its sweep cancelling
  // the buyer's RESERVED rows) must serialize against this read — otherwise a
  // create committing mid-ban leaves a live RESERVED row the sweep never saw.
  // Share mode blocks the ban's UPDATE until this tx commits (so the sweep
  // sees the new reservation) or waits for it (so we read status BANNED).
  const [buyer] = await db
    .select({
      status: buyers.status,
      banExpiresAt: buyers.banExpiresAt,
      emailVerifiedAt: buyers.emailVerifiedAt,
    })
    .from(buyers)
    .where(eq(buyers.id, input.buyerId))
    .for('share');
  if (!buyer) {
    throw new NotFoundException();
  }

  // Count the reservations that still hold an O11 slot (the rule is
  // occupiesDailySlot in @so/domain).
  const held = await db
    .select({ value: count() })
    .from(reservations)
    .where(
      and(
        eq(reservations.buyerId, input.buyerId),
        eq(reservations.venueId, offer.venueId),
        eq(reservations.date, offer.date),
        notInArray(reservations.status, [...STATUSES_FREEING_DAILY_SLOT]),
      ),
    );

  const check = checkCanReserve({
    buyerBanned: isBuyerBanned(buyer, input.now),
    emailVerified: buyer.emailVerifiedAt !== null,
    reservationsTodayForVenue: held[0]?.value ?? 0,
  });
  if (!check.allowed) {
    throw new ReservationCreateError(check.reason);
  }

  const decremented = await decrementBag(db, input.dailyOfferId);
  if (!decremented) {
    throw new ReservationCreateError('SOLD_OUT');
  }

  for (let attempt = 0; attempt < CODE_RETRY_LIMIT; attempt++) {
    const [row] = await db
      .insert(reservations)
      .values({
        dailyOfferId: input.dailyOfferId,
        venueId: offer.venueId,
        buyerId: input.buyerId,
        date: offer.date,
        code: generateCode(),
      })
      .onConflictDoNothing()
      .returning();
    if (row) {
      await db.insert(reservationEvents).values({
        reservationId: row.id,
        event: 'RESERVE',
        actor: 'BUYER',
      });
      return row;
    }
  }
  throw new ReservationCreateError('CODE_GENERATION_FAILED');
}
