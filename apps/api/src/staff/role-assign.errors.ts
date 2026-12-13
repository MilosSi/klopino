/**
 * Anti-escalation refusal. Thrown when the pure `canAssignRole`
 * predicate denies the actor minting the requested role in the requested scope:
 * a CHAIN_OWNER reaching for ADMIN, a venue role on a venue outside the actor's
 * scope, a VENUE_STAFF minting anything, etc. Maps to 403 ROLE_NOT_ASSIGNABLE —
 * a forbidden action, not a missing resource (the actor IS authenticated staff).
 *
 * SELF_MANAGEMENT: an actor may never edit or remove their OWN
 * venue assignments — an owner locking themselves out of the panel is an
 * unrecoverable state only an admin could fix. Maps to 403 ROLE_SELF_MANAGEMENT.
 */
export type RoleAssignReason = 'NOT_ASSIGNABLE' | 'SELF_MANAGEMENT';

export class RoleAssignError extends Error {
  readonly code: string;
  constructor(readonly reason: RoleAssignReason = 'NOT_ASSIGNABLE') {
    super(`Role assignment refused: ${reason}`);
    this.name = 'RoleAssignError';
    this.code = `ROLE_${reason}`;
  }
}
