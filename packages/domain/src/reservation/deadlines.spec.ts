import {
  cancelCutoff,
  disputeDeadline,
  disputeOverdueCutoff,
  noShowDeadline,
  reserveOpen,
} from './deadlines';

// Expected values are hardcoded (not derived from the constants) so changing a
// rule constant (e.g. 60min → 61min) breaks a test instead of silently passing.
describe('deadlines', () => {
  it('cancel cutoff is exactly 2h before window start', () => {
    expect(cancelCutoff(new Date('2026-06-15T17:30:00Z'))).toEqual(
      new Date('2026-06-15T15:30:00Z'),
    );
  });

  it('no-show deadline is exactly 60min after window end', () => {
    expect(noShowDeadline(new Date('2026-06-15T18:30:00Z'))).toEqual(
      new Date('2026-06-15T19:30:00Z'),
    );
  });

  it('dispute deadline is exactly 24h after no-show was marked', () => {
    expect(disputeDeadline(new Date('2026-06-15T19:30:00Z'))).toEqual(
      new Date('2026-06-16T19:30:00Z'),
    );
  });

  it('dispute overdue cutoff is the set-query inverse of the dispute deadline', () => {
    // A dispute is overdue when disputeDeadline(noShowMarkedAt) < now, i.e.
    // noShowMarkedAt < disputeOverdueCutoff(now) — exactly 24h before now.
    expect(disputeOverdueCutoff(new Date('2026-06-16T19:30:00Z'))).toEqual(
      new Date('2026-06-15T19:30:00Z'),
    );
  });

  it('does not mutate the input date', () => {
    const input = new Date('2026-06-15T17:30:00Z');
    cancelCutoff(input);
    expect(input.toISOString()).toBe('2026-06-15T17:30:00.000Z');
  });

  // S8: the bag stays on offer until the END of the pickup window — a reserve
  // after that would be uncollectable by design.
  describe('reserveOpen', () => {
    const windowEnd = new Date('2026-06-15T18:30:00Z');
    it('open strictly before window end', () => {
      expect(reserveOpen(windowEnd, new Date('2026-06-15T18:29:59Z'))).toBe(true);
    });
    it('closed exactly at window end (boundary)', () => {
      expect(reserveOpen(windowEnd, new Date('2026-06-15T18:30:00Z'))).toBe(false);
    });
    it('closed after window end', () => {
      expect(reserveOpen(windowEnd, new Date('2026-06-15T19:00:00Z'))).toBe(false);
    });
  });
});
