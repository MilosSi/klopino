import { PRIORITY_TOKEN_TTL_DAYS, earnsTokenOnVenueCancel, tokenExpiry } from './priority-token';

// Expected values hardcoded (not derived from the constants) so a rule change
// breaks a test instead of silently passing.
describe('priority token (O13)', () => {
  it('ttl is 30 days', () => {
    expect(PRIORITY_TOKEN_TTL_DAYS).toBe(30);
  });

  it('expiry is exactly 30 days after earning', () => {
    expect(tokenExpiry(new Date('2026-07-01T10:00:00Z'))).toEqual(new Date('2026-07-31T10:00:00Z'));
  });

  it('does not mutate the input date', () => {
    const input = new Date('2026-07-01T10:00:00Z');
    tokenExpiry(input);
    expect(input.toISOString()).toBe('2026-07-01T10:00:00.000Z');
  });

  // A token is earned ONLY when the venue cancels a buyer who was already
  // locked in — i.e. past the buyer's own cancel cutoff (windowStart − 2h).
  describe('earnsTokenOnVenueCancel', () => {
    const windowStart = new Date('2026-07-14T17:30:00Z'); // cutoff 15:30
    it('not earned while the buyer could still have cancelled themselves', () => {
      expect(earnsTokenOnVenueCancel(windowStart, new Date('2026-07-14T12:00:00Z'))).toBe(false);
    });
    it('not earned exactly at the cutoff (the buyer had until this instant too)', () => {
      expect(earnsTokenOnVenueCancel(windowStart, new Date('2026-07-14T15:30:00Z'))).toBe(false);
    });
    it('earned one second past the cutoff — the buyer was trapped', () => {
      expect(earnsTokenOnVenueCancel(windowStart, new Date('2026-07-14T15:30:01Z'))).toBe(true);
    });
    it('earned mid-window (venue bails while the buyer may be en route)', () => {
      expect(earnsTokenOnVenueCancel(windowStart, new Date('2026-07-14T17:45:00Z'))).toBe(true);
    });
  });
});
