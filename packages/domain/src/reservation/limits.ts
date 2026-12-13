import { RESERVATION_STATUSES, type ReservationStatus } from '../enums';

// O11: a buyer may hold at most 2 reservations per venue per day, and a banned
// buyer may not reserve at all. The rule lives here; the API applies it under a
// transaction-scoped advisory lock so concurrent reserves cannot both pass it.

export const MAX_RESERVATIONS_PER_VENUE_PER_DAY = 2;

export type ReserveCheck =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason: 'BUYER_BANNED' | 'EMAIL_UNVERIFIED' | 'DAILY_LIMIT_REACHED';
    };

export function checkCanReserve(input: {
  readonly buyerBanned: boolean;
  // A buyer must confirm their email before they can reserve. A ban is
  // reported ahead of this so a banned account never learns its verification
  // state, and the daily-limit count is only reached by verified buyers.
  readonly emailVerified: boolean;
  readonly reservationsTodayForVenue: number;
}): ReserveCheck {
  if (input.buyerBanned) {
    return { allowed: false, reason: 'BUYER_BANNED' };
  }
  if (!input.emailVerified) {
    return { allowed: false, reason: 'EMAIL_UNVERIFIED' };
  }
  if (input.reservationsTodayForVenue >= MAX_RESERVATIONS_PER_VENUE_PER_DAY) {
    return { allowed: false, reason: 'DAILY_LIMIT_REACHED' };
  }
  return { allowed: true };
}

/**
 * Whether a reservation still counts toward the buyer's O11 limit for its venue
 * and day. A reservation stops counting when its bag went back on offer and the
 * buyer is not at fault: cancelled on time by the buyer, or cancelled by the
 * venue. A late cancel keeps counting. A `Record` over every status, so adding a
 * status fails to compile until it is classified here.
 */
const OCCUPIES_DAILY_SLOT: Readonly<Record<ReservationStatus, boolean>> = {
  RESERVED: true,
  CANCELLED_ON_TIME: false,
  CANCELLED_LATE: true,
  CANCELLED_BY_VENUE: false,
  COLLECTED: true,
  AUTO_CLOSED: true,
  NO_SHOW: true,
};

export function occupiesDailySlot(status: ReservationStatus): boolean {
  return OCCUPIES_DAILY_SLOT[status];
}

/** The statuses that free an O11 slot, for queries that count the others. */
export const STATUSES_FREEING_DAILY_SLOT: readonly ReservationStatus[] =
  RESERVATION_STATUSES.filter((status) => !occupiesDailySlot(status));
