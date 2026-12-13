import {
  RATING_PUBLIC_MIN,
  RELIABLE_MAX_CANCEL_RATE,
  RELIABLE_MIN_COLLECTED,
  isReliableVenue,
  ratingCutoff,
  ratingOpen,
  reliableWindowStart,
} from './rating';

// Expected values are hardcoded (not derived from the constants) so changing a
// rule constant breaks a test instead of silently passing.
describe('rating (O14)', () => {
  // The window is anchored to windowEndUtc, NOT a collection timestamp — the
  // three collect paths (swipe / venue code / phone lookup) don't all record
  // one, and windowEnd is within an hour of any real collection anyway.
  it('rating cutoff is exactly 48h after window end', () => {
    expect(ratingCutoff(new Date('2026-06-15T18:30:00Z'))).toEqual(
      new Date('2026-06-17T18:30:00Z'),
    );
  });

  // DST fall-back date (Europe/Belgrade 2026-10-25): pure UTC arithmetic must
  // not care — 48h is 48h.
  it('rating cutoff is DST-safe (UTC arithmetic)', () => {
    expect(ratingCutoff(new Date('2026-10-24T18:30:00Z'))).toEqual(
      new Date('2026-10-26T18:30:00Z'),
    );
  });

  describe('ratingOpen', () => {
    const windowEnd = new Date('2026-06-15T18:30:00Z');
    it('open strictly before the cutoff', () => {
      expect(ratingOpen(windowEnd, new Date('2026-06-17T18:29:59Z'))).toBe(true);
    });
    it('closed exactly at the cutoff (boundary)', () => {
      expect(ratingOpen(windowEnd, new Date('2026-06-17T18:30:00Z'))).toBe(false);
    });
    it('closed after the cutoff', () => {
      expect(ratingOpen(windowEnd, new Date('2026-06-18T10:00:00Z'))).toBe(false);
    });
  });

  it('does not mutate the input date', () => {
    const input = new Date('2026-06-15T18:30:00Z');
    ratingCutoff(input);
    expect(input.toISOString()).toBe('2026-06-15T18:30:00.000Z');
  });

  it('public average needs at least 20 valid ratings', () => {
    expect(RATING_PUBLIC_MIN).toBe(20);
  });
});

describe('reliable venue badge (O15)', () => {
  it('thresholds: 50 collected lifetime, <2% cancels over a 90-day window', () => {
    expect(RELIABLE_MIN_COLLECTED).toBe(50);
    expect(RELIABLE_MAX_CANCEL_RATE).toBeCloseTo(0.02);
  });

  it('window start is exactly 90 days before now', () => {
    expect(reliableWindowStart(new Date('2026-07-20T12:00:00Z'))).toEqual(
      new Date('2026-04-21T12:00:00Z'),
    );
  });

  it('earned: enough lifetime collections and a clean window', () => {
    expect(
      isReliableVenue({ collectedTotal: 50, windowCollected: 40, windowVenueCancelled: 0 }),
    ).toBe(true);
  });

  it('earned: cancel rate strictly under 2% (1 cancel in 100 window outcomes)', () => {
    expect(
      isReliableVenue({ collectedTotal: 120, windowCollected: 99, windowVenueCancelled: 1 }),
    ).toBe(true);
  });

  it('denied exactly at the 2% boundary (2 cancels in 100)', () => {
    expect(
      isReliableVenue({ collectedTotal: 120, windowCollected: 98, windowVenueCancelled: 2 }),
    ).toBe(false);
  });

  it('denied under 50 lifetime collections even with a spotless window', () => {
    expect(
      isReliableVenue({ collectedTotal: 49, windowCollected: 49, windowVenueCancelled: 0 }),
    ).toBe(false);
  });

  // A long-standing venue with a quiet quarter: no window outcomes at all is a
  // clean window (rate 0), not a division-by-zero.
  it('quiet 90-day window (0/0) counts as clean', () => {
    expect(
      isReliableVenue({ collectedTotal: 80, windowCollected: 0, windowVenueCancelled: 0 }),
    ).toBe(true);
  });

  it('a cancel in an otherwise quiet window denies the badge', () => {
    expect(
      isReliableVenue({ collectedTotal: 80, windowCollected: 0, windowVenueCancelled: 1 }),
    ).toBe(false);
  });
});
