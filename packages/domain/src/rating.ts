// Bag ratings (O14) + the public "Pouzdan lokal" badge (O15). Pure UTC
// arithmetic — windows are stored as UTC instants, so this is DST-safe.
//
// Rating VALIDITY is deliberately NOT here: whether a rating counts is derived
// at query time from the reservation's CURRENT status (= COLLECTED), the same
// never-mutate philosophy as billing. Nothing to compute, nothing to flip.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** How long after the pickup window a collected bag can be rated. */
export const RATING_WINDOW_HOURS = 48;

/** Valid ratings needed before a venue's average goes public (same rule for every venue). */
export const RATING_PUBLIC_MIN = 20;

/**
 * Latest moment a collected bag may be rated. Anchored to windowEndUtc, not a
 * collection timestamp — the three collect paths (buyer swipe / venue code /
 * phone lookup) don't all record one, and every real collection happens within
 * the window anyway.
 */
export function ratingCutoff(windowEndUtc: Date): Date {
  return new Date(windowEndUtc.getTime() + RATING_WINDOW_HOURS * HOUR_MS);
}

/** A rating may be created strictly before the cutoff. */
export function ratingOpen(windowEndUtc: Date, now: Date): boolean {
  return now.getTime() < ratingCutoff(windowEndUtc).getTime();
}

/** Lifetime collected bags a venue needs before the badge is even considered. */
export const RELIABLE_MIN_COLLECTED = 50;

/** Venue-cancel share of recent outcomes must stay strictly under this. */
export const RELIABLE_MAX_CANCEL_RATE = 0.02;

/** The cancel rate looks back this far — one bad week must not haunt a venue forever. */
export const RELIABLE_WINDOW_DAYS = 90;

/** Start of the rolling cancel-rate window. */
export function reliableWindowStart(now: Date): Date {
  return new Date(now.getTime() - RELIABLE_WINDOW_DAYS * DAY_MS);
}

/**
 * "Pouzdan lokal ✓" (O15) — carrot only, never a public shame number. Earned
 * with enough lifetime volume AND a recent venue-cancel rate strictly under
 * the threshold. A quiet window (no outcomes at all) counts as clean.
 */
export function isReliableVenue(input: {
  /** Lifetime COLLECTED reservations. */
  collectedTotal: number;
  /** COLLECTED reservations inside the rolling window. */
  windowCollected: number;
  /** CANCELLED_BY_VENUE reservations inside the rolling window. */
  windowVenueCancelled: number;
}): boolean {
  if (input.collectedTotal < RELIABLE_MIN_COLLECTED) return false;
  const outcomes = input.windowCollected + input.windowVenueCancelled;
  const rate = outcomes > 0 ? input.windowVenueCancelled / outcomes : 0;
  return rate < RELIABLE_MAX_CANCEL_RATE;
}
