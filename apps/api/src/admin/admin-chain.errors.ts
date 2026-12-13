/**
 * Typed failures for the admin chain invite endpoints.
 *
 * - OWNER_ALREADY_ACTIVE: resend-invite refused because the owner has already
 *   set a password (`passwordSetAt` NOT NULL) — the right tool is „Pošalji
 *   reset lozinke" (send-password-reset), which works for active owners.
 */
export type AdminChainReason = 'OWNER_ALREADY_ACTIVE';

export class AdminChainError extends Error {
  readonly code: string;
  constructor(readonly reason: AdminChainReason) {
    super(`Admin chain conflict: ${reason}`);
    this.name = 'AdminChainError';
    this.code = reason;
  }
}
