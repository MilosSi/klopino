export type AuthReason =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'INVALID_CREDENTIALS'
  | 'RATE_LIMITED'
  // Account recovery: a single opaque reason for any failed reset-token
  // redemption (missing / expired / already-consumed) so nothing leaks.
  | 'RESET_INVALID'
  // Buyer registration: the email is already in use by a live account.
  | 'EMAIL_TAKEN'
  // Buyer email verification: opaque reason for any failed verification-
  // token redemption (missing / expired / already-consumed).
  | 'VERIFICATION_INVALID';

export class AuthError extends Error {
  readonly code: string;
  constructor(readonly reason: AuthReason) {
    super(`Auth failure: ${reason}`);
    this.name = 'AuthError';
    this.code = `AUTH_${reason}`;
  }
}
