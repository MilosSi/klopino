/**
 * Daily-offer day-state conflicts (GTM §3.2 one-tap daily correction): the
 * ad-hoc "objavi danas" refusals plus the adjust floor (a total below today's
 * committed bags). All map to 409 as stable codes the frontends translate —
 * genuine conflicts with today's current state, with one exception:
 * CANCEL_REASON_REQUIRED is a can't-happen invariant guard (see its note
 * below), not a state conflict; it shares the family's 409 mapping.
 */
export type OfferPublishReason =
  | 'ALREADY_PUBLISHED'
  | 'WINDOW_PASSED'
  | 'NO_TEMPLATE'
  | 'BELOW_COMMITTED'
  | 'VENUE_PAUSED'
  // A per-category `counts` entry names a category the venue's
  // effective template has no line for — conflicts with the template's
  // current shape, same 409 family.
  | 'BAG_CATEGORY_NOT_IN_TEMPLATE'
  // Defensive only: the contracts schema's refine already guarantees
  // cancelReason is present whenever cancelReservations is true, so this
  // never fires from a real request — it exists so the service can narrow
  // the type without a non-null assertion (CLAUDE.md forbids `!`).
  | 'CANCEL_REASON_REQUIRED';

export class OfferPublishError extends Error {
  readonly code: string;
  constructor(readonly reason: OfferPublishReason) {
    super(`Ad-hoc publish conflict: ${reason}`);
    this.name = 'OfferPublishError';
    this.code = `DAILY_OFFER_${reason}`;
  }
}
