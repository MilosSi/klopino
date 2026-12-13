/**
 * Typed failures for the RESERVE creation flow. RESERVE is NOT a state-machine
 * transition (it creates the aggregate), so its guards live in the service, not
 * in domain `transition()`. Each reason is a stable code the frontends translate
 * via i18n; the API layer maps these to HTTP responses.
 */
export type ReservationCreateReason =
  | 'OFFER_UNAVAILABLE'
  | 'SOLD_OUT'
  | 'BUYER_BANNED'
  // The buyer must confirm their email before they can reserve.
  | 'EMAIL_UNVERIFIED'
  | 'DAILY_LIMIT_REACHED'
  | 'CODE_GENERATION_FAILED';

export class ReservationCreateError extends Error {
  readonly code: string;
  constructor(readonly reason: ReservationCreateReason) {
    super(`Reservation cannot be created: ${reason}`);
    this.name = 'ReservationCreateError';
    this.code = `RESERVATION_${reason}`;
  }
}
