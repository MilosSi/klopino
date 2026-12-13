// Reservation deadlines. Windows are stored as UTC instants (local Europe/Belgrade
// times are converted at the edge), so these are pure UTC arithmetic and therefore
// DST-safe. The local→UTC conversion (and its DST test) lives where windows are
// built from templates.

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const SIXTY_MINUTES_MS = 60 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/** Cancelling at or before this is on-time (no strike). */
export function cancelCutoff(windowStartUtc: Date): Date {
  return new Date(windowStartUtc.getTime() - TWO_HOURS_MS);
}

/** Latest moment a venue may mark a no-show. */
export function noShowDeadline(windowEndUtc: Date): Date {
  return new Date(windowEndUtc.getTime() + SIXTY_MINUTES_MS);
}

/**
 * Inverse of {@link noShowDeadline} for a set query: a reservation is past its
 * no-show deadline when its `windowEndUtc < autoCloseCutoff(now)`. Lets the
 * auto-close sweep filter in SQL (indexed) instead of loading every RESERVED row.
 */
export function autoCloseCutoff(now: Date): Date {
  return new Date(now.getTime() - SIXTY_MINUTES_MS);
}

/**
 * Latest moment a bag may be collected — the same instant as the no-show
 * deadline (windowEnd + 60min); after it, the auto-close cron takes over. Both
 * a venue confirm and a buyer swipe are barred past this point.
 */
export function collectionDeadline(windowEndUtc: Date): Date {
  return noShowDeadline(windowEndUtc);
}

/**
 * Earliest a buyer may swipe — 15min before the window opens (a buyer arriving a
 * little early). A swipe carries evidentiary weight (GPS + time, it can settle a
 * dispute), so it can't be registered arbitrarily early. A venue confirm has no
 * lower bound (the staff is physically present and in control of the bag).
 */
export function swipeWindowOpens(windowStartUtc: Date): Date {
  return new Date(windowStartUtc.getTime() - FIFTEEN_MINUTES_MS);
}

/** Latest moment a buyer may dispute a no-show. */
export function disputeDeadline(noShowMarkedAt: Date): Date {
  return new Date(noShowMarkedAt.getTime() + TWENTY_FOUR_HOURS_MS);
}

/**
 * Inverse of {@link disputeDeadline} for a set query (same pattern as
 * {@link autoCloseCutoff}): a dispute is past its decision deadline when its
 * reservation's `noShowMarkedAt < disputeOverdueCutoff(now)`. Lets the admin
 * queue count overdue disputes in SQL without inlining the 24h rule there.
 */
export function disputeOverdueCutoff(now: Date): Date {
  return new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);
}

/**
 * A bag can be reserved strictly BEFORE the pickup window ends (S8: it stays on
 * offer until the end of the window) — reserving later would be uncollectable
 * by design. The same instant gates browse visibility (listing must agree with
 * the reserve guard).
 */
export function reserveOpen(windowEndUtc: Date, now: Date): boolean {
  return now.getTime() < windowEndUtc.getTime();
}
