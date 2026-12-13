/**
 * Typed failures for the admin venue lifecycle and the serve-gate.
 * Each reason is a stable code the frontends translate via i18n; the API layer
 * maps these to HTTP responses in the domain exception filter.
 *
 * - NOT_SUSPENDED: reactivate requires the venue to be SUSPENDED (else 409).
 * - TERMINATED: a TERMINATED venue is final — no suspend/reactivate (409).
 * - VENUE_NOT_SERVING: the serve-gate — a SUSPENDED/TERMINATED venue can neither
 *   publish nor accept reservations (409).
 */
export type VenueLifecycleReason =
  | 'NOT_SUSPENDED'
  | 'TERMINATED'
  | 'VENUE_NOT_SERVING';

// Stable, translatable codes. NOT_SUSPENDED/TERMINATED get the VENUE_ prefix;
// VENUE_NOT_SERVING already carries it (the serve-gate's stable code), so it
// isn't double-prefixed.
const VENUE_LIFECYCLE_CODE: Record<VenueLifecycleReason, string> = {
  NOT_SUSPENDED: 'VENUE_NOT_SUSPENDED',
  TERMINATED: 'VENUE_TERMINATED',
  VENUE_NOT_SERVING: 'VENUE_NOT_SERVING',
};

export class VenueLifecycleError extends Error {
  readonly code: string;
  constructor(readonly reason: VenueLifecycleReason) {
    super(`Venue lifecycle failure: ${reason}`);
    this.name = 'VenueLifecycleError';
    this.code = VENUE_LIFECYCLE_CODE[reason];
  }
}
