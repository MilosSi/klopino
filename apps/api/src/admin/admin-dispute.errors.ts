export type DisputeAdminReason =
  | 'NOT_OPEN'
  | 'NOT_RESOLVED'
  | 'ALREADY_OVERRIDDEN'
  | 'OVERRIDE_SAME_OUTCOME';

/**
 * Admin-side dispute resolution failures — all state conflicts (409).
 * NOT_OPEN: the guarded resolve update matched no OPEN row (already resolved
 * or never open). Past-deadline is NOT modelled here: the domain
 * `DISPUTE_RESOLVE_BUYER` transition re-checks the 24h window and throws a
 * `DeadlinePassedError`, which the filter already maps to 409.
 * Override (storno): NOT_RESOLVED — an OPEN dispute uses the
 * normal resolve endpoints; ALREADY_OVERRIDDEN — one override max per
 * dispute; OVERRIDE_SAME_OUTCOME — the requested direction would not change
 * the effective outcome.
 */
export class DisputeAdminError extends Error {
  readonly code: string;
  constructor(readonly reason: DisputeAdminReason) {
    super(`Dispute admin failure: ${reason}`);
    this.name = 'DisputeAdminError';
    this.code = `DISPUTE_${reason}`;
  }
}
