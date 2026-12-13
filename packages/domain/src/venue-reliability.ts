import type { VenueCancelReason } from './enums';
import { VENUE_CANCEL_REASONS } from './enums';
import { isNoShowRedFlag } from './stats';

// Admin-only weighted "reliability score" fed by venue-cancellation reasons
// (VENUE_CANCEL, see reservation/transition.ts). Seed weights — heavier means
// a worse offense against a buyer who already reserved. SOLD_OUT_OFFLINE and
// STAFF_ERROR break a promise the venue itself made (avoidable); VENUE_CLOSED
// and OTHER are ambiguous/unplanned; NO_SURPLUS_TODAY is the mildest — surplus
// is inherently unpredictable, so it barely counts against the venue.
export const VENUE_CANCEL_WEIGHTS: Record<VenueCancelReason, number> = {
  NO_SURPLUS_TODAY: 1,
  VENUE_CLOSED: 2,
  OTHER: 2,
  SOLD_OUT_OFFLINE: 3,
  STAFF_ERROR: 3,
};

/**
 * Weighted venue-cancellation total normalised by activity volume. The
 * denominator `terminalCount` is the noShowRate denominator from stats.ts
 * (COLLECTED + AUTO_CLOSED + NO_SHOW — cancellations are NOT part of it), so
 * this is NOT a bounded share and can exceed 1; higher = worse. Null when
 * terminalCount <= 0 — "no data yet", distinguishable from a proven-clean 0
 * (same convention as pickupRate/noShowRate in stats.ts).
 */
export function reliabilityScore(
  countsByReason: Partial<Record<VenueCancelReason, number>>,
  terminalCount: number,
): number | null {
  if (terminalCount <= 0) return null;
  let weightedSum = 0;
  for (const reason of VENUE_CANCEL_REASONS) {
    weightedSum += VENUE_CANCEL_WEIGHTS[reason] * (countsByReason[reason] ?? 0);
  }
  return weightedSum / terminalCount;
}

/** Only OTHER requires the free-text note — every other reason is self-explanatory. */
export function cancelReasonRequiresNote(reason: VenueCancelReason): boolean {
  return reason === 'OTHER';
}

/**
 * Reliability threshold for the admin red flag: one STAFF_ERROR
 * venue-cancellation (weight 3) per ~6 outcome reservations trips it. A venue
 * can clear the 25% no-show threshold cleanly yet still rack up venue-caused
 * cancellations — this catches that case.
 */
export const RELIABILITY_RED_FLAG = 0.5;

export interface VenueRedFlagInput {
  /** noShowRate over terminal outcomes (stats.ts); null before any outcome. */
  readonly noShowRate: number | null;
  /** reliabilityScore (above); null before any outcome. */
  readonly reliabilityScore: number | null;
  /** Total CANCELLED_BY_VENUE reservations (unweighted, all reasons). */
  readonly venueCancelCount: number;
}

/**
 * The composite red-flag rule (a signal for a HUMAN, never an automatic
 * penalty): no-show rate strictly above 25% (isNoShowRedFlag), OR reliability
 * score strictly above RELIABILITY_RED_FLAG, OR a venue whose entire history is
 * venue-cancellations (score null because there are zero outcome reservations
 * to divide by, but venueCancelCount > 0) — an all-cancellations venue must not
 * evade the flag via the null "no data" convention.
 */
export function isVenueRedFlag(input: VenueRedFlagInput): boolean {
  return (
    isNoShowRedFlag(input.noShowRate) ||
    (input.reliabilityScore !== null && input.reliabilityScore > RELIABILITY_RED_FLAG) ||
    (input.reliabilityScore === null && input.venueCancelCount > 0)
  );
}
