import { describe, expect, it } from 'vitest';
import {
  attentionSignals,
  co2eSavedKg,
  deltaPct,
  NO_SHOW_RED_FLAG,
  isNoShowRedFlag,
  noShowRate,
  pickupRate,
  previousWindow,
  rateDelta,
  sellThroughRate,
  shiftISO,
  soldCount,
  weekdayAverages,
} from './stats';

// AUTO_CLOSED mirrors billing: an unmarked reservation auto-closes as a
// collected outcome (BILL_BAG_FEE + INCREMENT_COLLECTED_BAGS), so owner stats
// must count it as sold — otherwise the dashboard disagrees with the invoice.
describe('soldCount', () => {
  it('counts COLLECTED and AUTO_CLOSED as sold', () => {
    expect(soldCount({ collected: 3, autoClosed: 2, noShow: 1 })).toBe(5);
  });
});

describe('anti-fraud red flag (GTM: expected 5-10%, >25% = crvena zastavica)', () => {
  it('threshold is 25%', () => {
    expect(NO_SHOW_RED_FLAG).toBeCloseTo(0.25);
  });
  it('flags strictly above the threshold; boundary and below stay clean', () => {
    expect(isNoShowRedFlag(0.26)).toBe(true);
    expect(isNoShowRedFlag(0.25)).toBe(false);
    expect(isNoShowRedFlag(0.1)).toBe(false);
  });
  it('no data (null rate) is never a flag', () => {
    expect(isNoShowRedFlag(null)).toBe(false);
  });
});

describe('pickupRate / noShowRate', () => {
  it('rates are over terminal outcomes only (cancellations excluded upstream)', () => {
    const counts = { collected: 8, autoClosed: 1, noShow: 1 };
    expect(pickupRate(counts)).toBeCloseTo(0.9);
    expect(noShowRate(counts)).toBeCloseTo(0.1);
  });

  it('are null when there are no terminal outcomes yet (no fake 0% / 100%)', () => {
    const counts = { collected: 0, autoClosed: 0, noShow: 0 };
    expect(pickupRate(counts)).toBeNull();
    expect(noShowRate(counts)).toBeNull();
  });

  it('sum to 1 whenever defined', () => {
    const counts = { collected: 5, autoClosed: 2, noShow: 3 };
    const pickup = pickupRate(counts);
    const noShow = noShowRate(counts);
    if (pickup === null || noShow === null) throw new Error('expected rates');
    expect(pickup + noShow).toBeCloseTo(1);
  });
});

describe('deltaPct', () => {
  it('is the relative change vs the previous period', () => {
    expect(deltaPct(120, 100)).toBeCloseTo(0.2);
    expect(deltaPct(80, 100)).toBeCloseTo(-0.2);
  });

  it('is null when the previous period had nothing to compare against', () => {
    expect(deltaPct(5, 0)).toBeNull();
  });

  it('is 0 for no change', () => {
    expect(deltaPct(0, 0)).toBeNull();
    expect(deltaPct(100, 100)).toBe(0);
  });
});

describe('co2eSavedKg', () => {
  it('multiplies sold bags by the per-bag factor (Too Good To Go public figure, 2.7kg)', () => {
    expect(co2eSavedKg(0)).toBe(0);
    expect(co2eSavedKg(10)).toBeCloseTo(27);
  });
});

describe('sellThroughRate', () => {
  it('is sold over published', () => {
    expect(sellThroughRate(96, 120)).toBeCloseTo(0.8);
  });
  it('is null when nothing was published (no fake 0%)', () => {
    expect(sellThroughRate(0, 0)).toBeNull();
  });
  it('caps at 1 even if auto-closed rows outnumber a shrunken offer', () => {
    expect(sellThroughRate(5, 4)).toBe(1);
  });
});

describe('weekdayAverages', () => {
  it('averages sold bags per weekday, Monday-first', () => {
    // 2026-06-08 is a Monday; two weeks with different values.
    const days = [
      { date: '2026-06-08', bagsSold: 2 }, // Mon
      { date: '2026-06-09', bagsSold: 0 }, // Tue
      { date: '2026-06-13', bagsSold: 6 }, // Sat
      { date: '2026-06-15', bagsSold: 4 }, // Mon
      { date: '2026-06-20', bagsSold: 8 }, // Sat
    ];
    const averages = weekdayAverages(days);
    expect(averages).toHaveLength(7);
    expect(averages[0]).toBeCloseTo(3); // Mon (2+4)/2
    expect(averages[1]).toBeCloseTo(0); // Tue
    expect(averages[5]).toBeCloseTo(7); // Sat (6+8)/2
    expect(averages[6]).toBe(0); // Sun — no occurrences
  });
});

describe('previousWindow', () => {
  it('is the same number of days immediately before the range', () => {
    expect(previousWindow('2026-07-01', '2026-07-12')).toEqual({
      prevStart: '2026-06-19',
      prevEnd: '2026-06-30',
    });
  });
  it('a single day compares with the previous day', () => {
    expect(previousWindow('2026-07-04', '2026-07-04')).toEqual({
      prevStart: '2026-07-03',
      prevEnd: '2026-07-03',
    });
  });
  it('never compares one day against a whole month (month start)', () => {
    expect(previousWindow('2026-07-01', '2026-07-01')).toEqual({
      prevStart: '2026-06-30',
      prevEnd: '2026-06-30',
    });
  });
});

describe('rateDelta', () => {
  it('is a pp difference between two rates', () => {
    expect(rateDelta(0.7, 0.55)).toBeCloseTo(0.15);
  });
  it('is null when either side is unknown', () => {
    expect(rateDelta(null, 0.5)).toBeNull();
    expect(rateDelta(0.5, null)).toBeNull();
    expect(rateDelta(null, null)).toBeNull();
  });
});

describe('shiftISO', () => {
  it('shifts backward across a month boundary', () => {
    expect(shiftISO('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('shifts forward across a year boundary', () => {
    expect(shiftISO('2025-12-31', 1)).toBe('2026-01-01');
  });
  it('is a no-op for a zero-day shift', () => {
    expect(shiftISO('2026-07-04', 0)).toBe('2026-07-04');
  });
});

describe('attentionSignals', () => {
  const venue = (over: Record<string, unknown>) => ({
    venueId: '018f9a1e-0000-7000-8000-000000000001',
    name: 'V',
    publishedToday: 5,
    remainingToday: 2,
    outcomes: { collected: 8, autoClosed: 0, noShow: 1 },
    ...over,
  });

  it('flags venues without a published offer today (one aggregate signal)', () => {
    const signals = attentionSignals([
      venue({ publishedToday: 0 }),
      venue({ venueId: '018f9a1e-0000-7000-8000-000000000002', publishedToday: 0 }),
      venue({ venueId: '018f9a1e-0000-7000-8000-000000000003' }),
    ]);
    expect(signals).toContainEqual({
      kind: 'NO_OFFER_TODAY',
      venueId: null,
      venueName: null,
      value: 2,
    });
  });

  it('flags a venue whose window no-show rate tops 20% with enough outcomes', () => {
    const signals = attentionSignals([
      venue({ name: 'Novi Beograd', outcomes: { collected: 6, autoClosed: 0, noShow: 3 } }),
    ]);
    expect(signals).toContainEqual({
      kind: 'HIGH_NO_SHOW',
      venueId: '018f9a1e-0000-7000-8000-000000000001',
      venueName: 'Novi Beograd',
      value: expect.closeTo(1 / 3, 5) as number,
    });
  });

  it('does not cry wolf on tiny samples (under 5 outcomes)', () => {
    const signals = attentionSignals([
      venue({ outcomes: { collected: 2, autoClosed: 0, noShow: 2 } }),
    ]);
    expect(signals.filter((s) => s.kind === 'HIGH_NO_SHOW')).toHaveLength(0);
  });

  it('flags a sold-out venue today (consider raising quantity)', () => {
    const signals = attentionSignals([venue({ name: 'Vračar', remainingToday: 0 })]);
    expect(signals).toContainEqual({
      kind: 'SOLD_OUT_TODAY',
      venueId: '018f9a1e-0000-7000-8000-000000000001',
      venueName: 'Vračar',
      value: null,
    });
  });

  it('is empty when the day runs clean', () => {
    expect(attentionSignals([venue({})])).toEqual([]);
  });
});
