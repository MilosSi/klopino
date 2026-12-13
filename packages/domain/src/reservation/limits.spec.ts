import { checkCanReserve, occupiesDailySlot, STATUSES_FREEING_DAILY_SLOT } from './limits';

describe('checkCanReserve (O11: max 2 per venue per day)', () => {
  it('allows the 1st and 2nd reservation at a venue that day', () => {
    expect(
      checkCanReserve({
        buyerBanned: false,
        emailVerified: true,
        reservationsTodayForVenue: 0,
      }),
    ).toEqual({ allowed: true });
    expect(
      checkCanReserve({
        buyerBanned: false,
        emailVerified: true,
        reservationsTodayForVenue: 1,
      }),
    ).toEqual({ allowed: true });
  });

  it('rejects the 3rd reservation at the same venue that day', () => {
    expect(
      checkCanReserve({
        buyerBanned: false,
        emailVerified: true,
        reservationsTodayForVenue: 2,
      }),
    ).toEqual({ allowed: false, reason: 'DAILY_LIMIT_REACHED' });
  });

  it('rejects a banned buyer (ban takes precedence over the count)', () => {
    expect(
      checkCanReserve({
        buyerBanned: true,
        emailVerified: true,
        reservationsTodayForVenue: 0,
      }),
    ).toEqual({ allowed: false, reason: 'BUYER_BANNED' });
  });

  it('rejects an unverified email (verification is required to reserve)', () => {
    expect(
      checkCanReserve({
        buyerBanned: false,
        emailVerified: false,
        reservationsTodayForVenue: 0,
      }),
    ).toEqual({ allowed: false, reason: 'EMAIL_UNVERIFIED' });
  });

  it('reports a ban ahead of an unverified email (no state leak to a banned account)', () => {
    expect(
      checkCanReserve({
        buyerBanned: true,
        emailVerified: false,
        reservationsTodayForVenue: 0,
      }),
    ).toEqual({ allowed: false, reason: 'BUYER_BANNED' });
  });
});

describe('occupiesDailySlot (which reservations count toward O11)', () => {
  it('frees the slot when the buyer cancelled on time or the venue cancelled', () => {
    expect(occupiesDailySlot('CANCELLED_ON_TIME')).toBe(false);
    expect(occupiesDailySlot('CANCELLED_BY_VENUE')).toBe(false);
  });

  it('keeps the slot for every other status, including a late cancel', () => {
    for (const status of [
      'RESERVED',
      'CANCELLED_LATE',
      'COLLECTED',
      'AUTO_CLOSED',
      'NO_SHOW',
    ] as const) {
      expect(occupiesDailySlot(status)).toBe(true);
    }
  });

  it('lists the slot-freeing statuses for queries', () => {
    expect([...STATUSES_FREEING_DAILY_SLOT].sort()).toEqual([
      'CANCELLED_BY_VENUE',
      'CANCELLED_ON_TIME',
    ]);
  });
});
