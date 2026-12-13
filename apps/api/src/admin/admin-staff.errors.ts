/**
 * Typed failures for the platform-team endpoints.
 *
 * - STAFF_ALREADY_ACTIVE: resend-invite refused because the target admin has
 *   already set a password (`passwordSetAt` NOT NULL) — mirrors the chain
 *   owner's OWNER_ALREADY_ACTIVE.
 * - STAFF_SELF_OFFBOARD: an admin may never offboard their OWN account — the
 *   platform must keep at least the acting admin, and a self-lockout is
 *   unrecoverable from the panel.
 *
 * Both are state conflicts on an otherwise-valid target → 409.
 */
export type AdminStaffReason = 'STAFF_ALREADY_ACTIVE' | 'STAFF_SELF_OFFBOARD';

export class AdminStaffError extends Error {
  readonly code: string;
  constructor(readonly reason: AdminStaffReason) {
    super(`Admin staff conflict: ${reason}`);
    this.name = 'AdminStaffError';
    this.code = reason;
  }
}
