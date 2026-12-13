import { cancelCutoff } from './reservation/deadlines';

// Priority reservation token (O13): a buyer wronged by a LATE venue cancel
// (past their own cancel cutoff — they were locked in) or by a false no-show
// (dispute resolved in their favor) earns a one-shot token. They aim it at a
// venue ("čim objave — rezerviši mi"); the publish hook consumes armed tokens
// FIFO through the NORMAL reservation create flow. Pure rules only — the
// idempotent earn ledger and the consume mechanics live in the API/DB layer.

export const PRIORITY_TOKEN_TTL_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A token dies quietly 30 days after it was earned. */
export function tokenExpiry(earnedAt: Date): Date {
  return new Date(earnedAt.getTime() + PRIORITY_TOKEN_TTL_DAYS * DAY_MS);
}

/**
 * VENUE_CANCEL earns a token only when the buyer could no longer have walked
 * away themselves: strictly after cancelCutoff (windowStart − 2h). At the
 * cutoff instant the buyer still had the exit, so no token.
 */
export function earnsTokenOnVenueCancel(windowStartUtc: Date, at: Date): boolean {
  return at.getTime() > cancelCutoff(windowStartUtc).getTime();
}
