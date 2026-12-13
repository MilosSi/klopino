import { VENUE_CANCEL_REASONS } from './enums';
import {
  cancelReasonRequiresNote,
  isVenueRedFlag,
  RELIABILITY_RED_FLAG,
  reliabilityScore,
  VENUE_CANCEL_WEIGHTS,
} from './venue-reliability';

describe('reliabilityScore', () => {
  it('returns null when terminal count is 0 — "no data yet", not a proven-clean 0', () => {
    expect(reliabilityScore({ STAFF_ERROR: 2 }, 0)).toBeNull();
  });

  it('returns 0 for empty counts over terminal activity — a proven-clean venue', () => {
    expect(reliabilityScore({}, 10)).toBe(0);
  });

  it('exact weighted value: 1×STAFF_ERROR + 1×NO_SURPLUS_TODAY over 8 terminal', () => {
    // weights: STAFF_ERROR=3, NO_SURPLUS_TODAY=1 → (3 + 1) / 8 = 0.5
    expect(reliabilityScore({ STAFF_ERROR: 1, NO_SURPLUS_TODAY: 1 }, 8)).toBe(0.5);
  });

  it('exact weighted total across ALL five reasons at once', () => {
    // 2×1 + 1×2 + 3×2 + 1×3 + 2×3 = 2 + 2 + 6 + 3 + 6 = 19 → 19 / 10 = 1.9
    // (also shows the score is NOT a bounded share — it exceeds 1 here)
    const score = reliabilityScore(
      {
        NO_SURPLUS_TODAY: 2,
        VENUE_CLOSED: 1,
        OTHER: 3,
        SOLD_OUT_OFFLINE: 1,
        STAFF_ERROR: 2,
      },
      10,
    );
    expect(score).toBe(1.9);
  });

  it('STAFF_ERROR outweighs NO_SURPLUS_TODAY at equal counts', () => {
    expect(VENUE_CANCEL_WEIGHTS.STAFF_ERROR).toBeGreaterThan(VENUE_CANCEL_WEIGHTS.NO_SURPLUS_TODAY);
    const staffErrorScore = reliabilityScore({ STAFF_ERROR: 1 }, 8);
    const noSurplusScore = reliabilityScore({ NO_SURPLUS_TODAY: 1 }, 8);
    expect(staffErrorScore).not.toBeNull();
    expect(noSurplusScore).not.toBeNull();
    if (staffErrorScore === null || noSurplusScore === null) {
      throw new Error('scores must not be null with terminal activity');
    }
    expect(staffErrorScore).toBeGreaterThan(noSurplusScore);
  });
});

describe('cancelReasonRequiresNote', () => {
  for (const reason of VENUE_CANCEL_REASONS) {
    it(`is ${reason === 'OTHER' ? 'true' : 'false'} for ${reason}`, () => {
      expect(cancelReasonRequiresNote(reason)).toBe(reason === 'OTHER');
    });
  }
});

describe('isVenueRedFlag (the overview flag — no-show OR reliability OR cancels-only)', () => {
  const clean = { noShowRate: 0.05, reliabilityScore: 0.1, venueCancelCount: 1 };

  it('is false for a clean venue', () => {
    expect(isVenueRedFlag(clean)).toBe(false);
  });

  it('flags a no-show rate strictly above 25% (GTM rule)', () => {
    expect(isVenueRedFlag({ ...clean, noShowRate: 0.26 })).toBe(true);
    expect(isVenueRedFlag({ ...clean, noShowRate: 0.25 })).toBe(false);
  });

  it('flags a reliability score strictly above the threshold even with a clean no-show rate', () => {
    expect(RELIABILITY_RED_FLAG).toBe(0.5);
    expect(isVenueRedFlag({ noShowRate: 0, reliabilityScore: 0.6, venueCancelCount: 1 })).toBe(
      true,
    );
    expect(isVenueRedFlag({ noShowRate: 0, reliabilityScore: 0.5, venueCancelCount: 1 })).toBe(
      false,
    );
  });

  it('flags a venue whose only history is venue-cancellations (score null, cancelCount > 0)', () => {
    expect(isVenueRedFlag({ noShowRate: null, reliabilityScore: null, venueCancelCount: 2 })).toBe(
      true,
    );
  });

  it('does NOT flag a venue with no history at all (all null/zero)', () => {
    expect(isVenueRedFlag({ noShowRate: null, reliabilityScore: null, venueCancelCount: 0 })).toBe(
      false,
    );
  });
});
