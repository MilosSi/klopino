import type { StaffRole } from './enums';
import { assertNever } from './venue';

// Pure RBAC scoping. No I/O: the caller resolves the user's role + scope
// (ADMIN is platform-scoped; CHAIN_OWNER carries a chainId; VENUE_OWNER/VENUE_STAFF
// carry their active venue assignments) and the target venue's chain, then asks
// these predicates. The DB query that *lists* a user's accessible venues lives in
// the data layer; here we only decide access for a known venue, so scope checks
// never depend on values from the request body.

export interface AdminContext {
  readonly role: 'ADMIN';
}

export interface ChainOwnerContext {
  readonly role: 'CHAIN_OWNER';
  readonly chainId: string;
}

export interface VenueScopedContext {
  readonly role: 'VENUE_OWNER' | 'VENUE_STAFF';
  /** Venues the account is actively assigned to (deactivated assignments excluded by the caller). */
  readonly venueIds: readonly string[];
}

export type StaffContext = AdminContext | ChainOwnerContext | VenueScopedContext;

export interface VenueRef {
  readonly id: string;
  readonly chainId: string;
}

/** Whether the user may read/write the given venue's resources. */
export function canAccessVenue(user: StaffContext, venue: VenueRef): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role === 'CHAIN_OWNER') {
    return venue.chainId === user.chainId;
  }
  return user.venueIds.includes(venue.id);
}

/**
 * Whether `actor` may assign `targetRole` within `scope` — the anti-escalation
 * rule.
 *
 * - ADMIN may assign any role, anywhere.
 * - ADMIN is minted only by another ADMIN (never by chain or venue staff).
 * - CHAIN_OWNER may mint another CHAIN_OWNER within its own chain.
 * - Venue roles (VENUE_OWNER/VENUE_STAFF) may be assigned by an owner-type actor
 *   (CHAIN_OWNER or VENUE_OWNER) that can reach the venue; VENUE_STAFF assigns
 *   nothing.
 *
 * @param actor   - The authenticated user performing the assignment.
 * @param targetRole - The role to be granted.
 * @param scope   - Chain (always required) and optionally a specific venue. Venue
 *                  roles require `venueId`; chain-level roles use `chainId` only.
 */
export function canAssignRole(
  actor: StaffContext,
  targetRole: StaffRole,
  scope: { chainId: string; venueId?: string },
): boolean {
  if (actor.role === 'ADMIN') return true; // ADMIN assigns anything, anywhere

  // Allow-list over the target role (exhaustive: a new STAFF_ROLES member breaks
  // compilation here rather than silently becoming assignable — fail safe).
  switch (targetRole) {
    case 'ADMIN':
      // Only an ADMIN actor (handled above) mints ADMIN.
      return false;
    case 'CHAIN_OWNER':
      // CHAIN_OWNER may mint another CHAIN_OWNER within its own chain.
      return actor.role === 'CHAIN_OWNER' && actor.chainId === scope.chainId;
    case 'VENUE_OWNER':
    case 'VENUE_STAFF': {
      if (actor.role === 'VENUE_STAFF') return false;
      if (scope.venueId === undefined) return false;
      return canAccessVenue(actor, { id: scope.venueId, chainId: scope.chainId });
    }
    default:
      return assertNever(targetRole);
  }
}
