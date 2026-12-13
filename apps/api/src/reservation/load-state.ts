import { type DbExecutor } from '@so/db/client';
import { dailyOffers, reservations, venues } from '@so/db/schema';
import { type FeeModel, type ReservationState } from '@so/domain';
import { eq } from 'drizzle-orm';
import { reservationBagFee } from '../billing/reservation-bag-fee';

export interface LoadedReservation {
  readonly state: ReservationState;
  readonly venueId: string;
  readonly buyerId: string;
  readonly dailyOfferId: string;
  /**
   * The per-bag fee for THIS reservation — see reservationBagFee.
   * Computed once here so apply-effects never knows the fee model.
   */
  readonly bagFee: number;
  /** The fee model behind `bagFee` and the offer snapshot price — log context only. */
  readonly feeModel: FeeModel;
  readonly price: number;
  /** The venue's trial end — fee effects are silenced while in trial. */
  readonly trialEndsAt: Date | null;
}

/**
 * Load the domain `ReservationState` (joining the offer for its window and the
 * venue for its location) plus the ids the effect applier needs.
 *
 * `now` decides which billing period's pricing applies (effective-dated
 * pricing): the fee resolves through reservationBagFee (model-aware) for
 * billingPeriodOf(now) — an admin pricing change takes effect from the next
 * invoice, never mid-period.
 */
export async function loadReservation(
  db: DbExecutor,
  reservationId: string,
  now: Date,
): Promise<LoadedReservation | null> {
  const [row] = await db
    .select({
      status: reservations.status,
      venueId: reservations.venueId,
      buyerId: reservations.buyerId,
      dailyOfferId: reservations.dailyOfferId,
      noShowMarkedAt: reservations.noShowMarkedAt,
      swipeAt: reservations.swipeAt,
      swipeLat: reservations.swipeLat,
      swipeLng: reservations.swipeLng,
      windowStartUtc: dailyOffers.windowStartUtc,
      windowEndUtc: dailyOffers.windowEndUtc,
      price: dailyOffers.price,
      venueLat: venues.lat,
      venueLng: venues.lng,
      chainId: venues.chainId,
      trialEndsAt: venues.trialEndsAt,
    })
    .from(reservations)
    .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
    .innerJoin(venues, eq(reservations.venueId, venues.id))
    .where(eq(reservations.id, reservationId))
    // Lock the reservation row (only it — not the joined offer/venue) so two
    // overlapping apply() transactions serialize here: the second blocks until
    // the first commits, then re-reads the new status and the transition no-ops.
    // This is what keeps a cron rerun / double tap from double-billing; the
    // partial unique index on billing_items is the backstop.
    .for('update', { of: reservations });

  if (!row) {
    return null;
  }
  const bagFee = await reservationBagFee(db, {
    chainId: row.chainId,
    now,
    price: row.price,
  });
  return {
    state: {
      status: row.status,
      windowStartUtc: row.windowStartUtc,
      windowEndUtc: row.windowEndUtc,
      noShowMarkedAt: row.noShowMarkedAt,
      swipeAt: row.swipeAt,
      swipeLat: row.swipeLat,
      swipeLng: row.swipeLng,
      venueLat: row.venueLat,
      venueLng: row.venueLng,
    },
    venueId: row.venueId,
    buyerId: row.buyerId,
    dailyOfferId: row.dailyOfferId,
    bagFee: bagFee.amount,
    feeModel: bagFee.feeModel,
    price: row.price,
    trialEndsAt: row.trialEndsAt,
  };
}
