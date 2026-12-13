// Venue enums — the single source for these string unions. @so/db uses them
// for pgEnum columns and @so/contracts re-exports them, so a status value can
// never drift between the database, the API and the UI.

export const VENUE_TYPES = ['BAKERY', 'RESTAURANT', 'MARKET', 'PASTRY'] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

export const VENUE_STATUSES = ['ONBOARDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED'] as const;
export type VenueStatus = (typeof VENUE_STATUSES)[number];

/**
 * Compile-time exhaustiveness guard: a `switch` over a union that forgets a
 * case fails to typecheck here, and throws if reached at runtime.
 */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}

/** The two owner-controlled switches + the admin lifecycle, in one place. */
export interface VenueGateInput {
  readonly status: VenueStatus;
  readonly deactivated: boolean;
}

/**
 * Publish-gate: does this venue get a daily offer (cron and ad-hoc alike)?
 * Admin lifecycle (SUSPENDED/TERMINATED) always wins; the owner's publishing
 * pause and deactivation each stop future publishing. ONBOARDING publishes
 * (P2 — a venue being onboarded may already sell).
 */
export function venuePublishes(
  venue: VenueGateInput & { readonly publishingPaused: boolean },
): boolean {
  return venueServes(venue) && !venue.publishingPaused;
}

/**
 * Serve-gate (P2): may this venue accept a reservation right now? A publishing
 * PAUSE deliberately does not stop serving — pause is forward-looking, buyers
 * with live reservations still collect. Deactivation and admin lifecycle do.
 */
export function venueServes(venue: VenueGateInput): boolean {
  if (venue.status === 'SUSPENDED' || venue.status === 'TERMINATED') return false;
  return !venue.deactivated;
}
