import { describe, expect, it } from 'vitest';
import {
  evaluateChainPerformance,
  MIN_PUBLISHED_FOR_RATES,
  PUBLISHED_DROP_RATIO,
  REVENUE_DROP_RATIO,
  type VenuePerformanceInput,
  type VenueWindowAggregates,
} from './performance';

function win(over: Partial<VenueWindowAggregates> = {}): VenueWindowAggregates {
  return { collected: 0, autoClosed: 0, noShow: 0, published: 0, revenue: 0, ...over };
}

function venue(
  venueId: string,
  current: Partial<VenueWindowAggregates>,
  previous: Partial<VenueWindowAggregates> = {},
): VenuePerformanceInput {
  return { venueId, current: win(current), previous: win(previous) };
}

describe('evaluateChainPerformance — chain average & eligibility', () => {
  it('no venues → null average, nothing else', () => {
    const result = evaluateChainPerformance([]);
    expect(result.chainSellThrough).toBeNull();
    expect(result.venues).toEqual([]);
    expect(result.alerts).toEqual([]);
  });

  it('0 published → null rates, null status, no alerts (never 0%)', () => {
    const result = evaluateChainPerformance([venue('v1', {})]);
    const v1 = result.venues[0];
    expect(v1?.sellThroughRate).toBeNull();
    expect(v1?.noShowRate).toBeNull();
    expect(v1?.diffFromChainPp).toBeNull();
    expect(v1?.status).toBeNull();
    expect(result.alerts).toEqual([]);
  });

  it('chain average is volume-weighted: total sold / total published', () => {
    const result = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 20 }), // 1.0
      venue('v2', { published: 20, collected: 10 }), // 0.5
    ]);
    expect(result.chainSellThrough).toBe(30 / 40);
  });

  it('a venue below MIN_PUBLISHED_FOR_RATES gets no benchmark and no status', () => {
    const result = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 20 }),
      venue('v2', { published: 20, collected: 18 }),
      venue('small', { published: MIN_PUBLISHED_FOR_RATES - 1, collected: 1 }),
    ]);
    const small = result.venues.find((entry) => entry.venueId === 'small');
    expect(small?.sellThroughRate).not.toBeNull(); // the raw rate still exists
    expect(small?.diffFromChainPp).toBeNull();
    expect(small?.status).toBeNull();
  });

  it('single eligible venue → no benchmark (diff/status null), no benchmark alerts', () => {
    const result = evaluateChainPerformance([venue('v1', { published: 20, collected: 4 })]);
    const v1 = result.venues[0];
    expect(v1?.diffFromChainPp).toBeNull();
    expect(v1?.status).toBeNull();
    expect(result.alerts).toEqual([]);
  });

  it('the chain average includes ineligible venues volumes (below MIN_PUBLISHED_FOR_RATES still counts)', () => {
    const result = evaluateChainPerformance([
      venue('a', { published: 20, collected: 20 }),
      venue('b', { published: 20, collected: 10 }),
      venue('c', { published: 5, collected: 0 }), // ineligible: published < MIN_PUBLISHED_FOR_RATES
    ]);
    expect(result.chainSellThrough).toBe(30 / 45);
  });

  it('AUTO_CLOSED counts as sold exactly like collected — chain totals and per-venue results match', () => {
    const allCollected = evaluateChainPerformance([
      venue('x', { published: 20, collected: 10 }),
      venue('y', { published: 20, collected: 20 }),
    ]);
    const split = evaluateChainPerformance([
      venue('x', { published: 20, collected: 10 }),
      venue('y', { published: 20, collected: 8, autoClosed: 12 }),
    ]);
    expect(split.chainSellThrough).toBe(allCollected.chainSellThrough);
    expect(split.chainSellThrough).toBe(30 / 40);

    const ySplit = split.venues.find((entry) => entry.venueId === 'y');
    const yAllCollected = allCollected.venues.find((entry) => entry.venueId === 'y');
    expect(ySplit?.sellThroughRate).toBe(yAllCollected?.sellThroughRate);
    expect(ySplit?.status).toBe(yAllCollected?.status);
    expect(split.alerts.map((entry) => entry.kind)).toEqual(
      allCollected.alerts.map((entry) => entry.kind),
    );
  });
});

describe('evaluateChainPerformance — statuses', () => {
  // A 20/20=1.0, B 18/20=0.9, C 12/20=0.6 → chain 50/60 = 0.8333…
  const trio = [
    venue('a', { published: 20, collected: 20 }),
    venue('b', { published: 20, collected: 18 }),
    venue('c', { published: 20, collected: 12 }),
  ];

  it('within 5pp of the chain average (or above) → EXCELLENT', () => {
    const result = evaluateChainPerformance(trio);
    expect(result.venues.find((entry) => entry.venueId === 'a')?.status).toBe('EXCELLENT');
  });

  it('between 5 and 15pp below → AVERAGE', () => {
    const result = evaluateChainPerformance(trio);
    // b: 0.9 − 0.8333 = +0.067 → EXCELLENT; c: 0.6 − 0.8333 = −0.233 → NEEDS_ATTENTION
    expect(result.venues.find((entry) => entry.venueId === 'b')?.status).toBe('EXCELLENT');
    expect(result.venues.find((entry) => entry.venueId === 'c')?.status).toBe('NEEDS_ATTENTION');
  });

  it('AVERAGE band: ~8pp below the average', () => {
    // A 20/20, B 15/20=0.75 → chain 35/40 = 0.875; B diff = −0.125 → AVERAGE
    const result = evaluateChainPerformance([
      venue('a', { published: 20, collected: 20 }),
      venue('b', { published: 20, collected: 15 }),
    ]);
    expect(result.venues.find((entry) => entry.venueId === 'b')?.status).toBe('AVERAGE');
  });

  it('a danger alert forces NEEDS_ATTENTION even without a benchmark', () => {
    // Single venue (no benchmark) with a sell-through crash vs previous window.
    const result = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 5 }, { published: 20, collected: 20 }),
    ]);
    const v1 = result.venues[0];
    expect(result.alerts.some((alert) => alert.kind === 'SELL_THROUGH_DROP')).toBe(true);
    expect(v1?.status).toBe('NEEDS_ATTENTION');
  });

  it('IEEE-754 dust cannot flip the EXCELLENT/AVERAGE boundary at exactly −5pp (two fraction paths)', () => {
    // Path 1: rate 7/10=0.7 vs chain 15/20=0.75 → raw float diff is
    // −0.050000000000000044 (MORE negative than −0.05) which a naive `>=`
    // comparison would misclassify as AVERAGE; the true distance is exactly
    // −5pp, so bp-rounding must keep it EXCELLENT.
    const path1 = evaluateChainPerformance([
      venue('x', { published: 10, collected: 7 }),
      venue('y', { published: 10, collected: 8 }),
    ]);
    expect(path1.venues.find((entry) => entry.venueId === 'x')?.status).toBe('EXCELLENT');

    // Path 2: rate 11/20=0.55 vs chain 24/40=0.6 → raw float diff is
    // −0.04999999999999993 (LESS negative than −0.05); bp-rounding still
    // lands on the same −500bp boundary.
    const path2 = evaluateChainPerformance([
      venue('x', { published: 20, collected: 11 }),
      venue('y', { published: 20, collected: 13 }),
    ]);
    expect(path2.venues.find((entry) => entry.venueId === 'x')?.status).toBe('EXCELLENT');
  });
});

describe('evaluateChainPerformance — alerts', () => {
  it('SELL_THROUGH_BELOW_CHAIN fires ≥15pp below the average, with rates in the payload', () => {
    // A 20/20=1.0, B 10/20=0.5 → chain 0.75; B diff −0.25.
    const result = evaluateChainPerformance([
      venue('a', { published: 20, collected: 20 }),
      venue('b', { published: 20, collected: 10 }),
    ]);
    const alert = result.alerts.find((entry) => entry.kind === 'SELL_THROUGH_BELOW_CHAIN');
    expect(alert?.venueId).toBe('b');
    expect(alert?.severity).toBe('danger');
    expect(alert?.value).toBeCloseTo(-0.25);
    expect(alert?.current).toBe(0.5);
    expect(alert?.baseline).toBe(0.75);
  });

  it('…does not fire ~7pp below the average', () => {
    // A 20/20, B 16/20=0.8 → chain 0.9; B diff −0.1 → AVERAGE, no alert.
    const result = evaluateChainPerformance([
      venue('a', { published: 20, collected: 20 }),
      venue('b', { published: 20, collected: 16 }),
    ]);
    expect(result.alerts.filter((entry) => entry.kind === 'SELL_THROUGH_BELOW_CHAIN')).toEqual([]);
  });

  it('IEEE-754 dust cannot mask a genuine −15pp breach (two fraction paths, both fire + NEEDS_ATTENTION)', () => {
    // Path 1: rate 12/20=0.6 vs chain 30/40=0.75 → raw float diff is
    // −0.15000000000000002.
    const path1 = evaluateChainPerformance([
      venue('a', { published: 20, collected: 18 }),
      venue('c', { published: 20, collected: 12 }),
    ]);
    const alert1 = path1.alerts.find(
      (entry) => entry.kind === 'SELL_THROUGH_BELOW_CHAIN' && entry.venueId === 'c',
    );
    expect(alert1).toBeDefined();
    expect(path1.venues.find((entry) => entry.venueId === 'c')?.status).toBe('NEEDS_ATTENTION');

    // Path 2: rate 16/20=0.8 vs chain 76/80=0.95 → raw float diff is
    // −0.1499999999999999.
    const path2 = evaluateChainPerformance([
      venue('a', { published: 60, collected: 60 }),
      venue('b', { published: 20, collected: 16 }),
    ]);
    const alert2 = path2.alerts.find(
      (entry) => entry.kind === 'SELL_THROUGH_BELOW_CHAIN' && entry.venueId === 'b',
    );
    expect(alert2).toBeDefined();
    expect(path2.venues.find((entry) => entry.venueId === 'b')?.status).toBe('NEEDS_ATTENTION');
  });

  it('SELL_THROUGH_DROP fires on ≥15pp fall vs previous window (both windows eligible)', () => {
    const result = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 15 }, { published: 20, collected: 20 }), // 0.75 ← 1.0
    ]);
    const alert = result.alerts.find((entry) => entry.kind === 'SELL_THROUGH_DROP');
    expect(alert?.severity).toBe('danger');
    expect(alert?.current).toBe(0.75);
    expect(alert?.baseline).toBe(1);
  });

  it('drop rules stay silent when the previous window is below the sample minimum', () => {
    const result = evaluateChainPerformance([
      venue(
        'v1',
        { published: 20, collected: 5, revenue: 100 },
        { published: MIN_PUBLISHED_FOR_RATES - 1, collected: 9, revenue: 4500 },
      ),
    ]);
    expect(result.alerts).toEqual([]);
  });

  it('REVENUE_DROP fires exactly at the −25% boundary (inclusive)', () => {
    const result = evaluateChainPerformance([
      venue(
        'v1',
        { published: 20, collected: 15, revenue: 7500 },
        { published: 20, collected: 20, revenue: 10000 },
      ),
    ]);
    const alert = result.alerts.find((entry) => entry.kind === 'REVENUE_DROP');
    expect(alert?.severity).toBe('warning');
    expect(alert?.value).toBe(-REVENUE_DROP_RATIO);
    expect(alert?.current).toBe(7500);
    expect(alert?.baseline).toBe(10000);
  });

  it('PUBLISHED_DROP fires exactly at the −30% boundary (inclusive)', () => {
    const result = evaluateChainPerformance([
      venue('v1', { published: 14, collected: 14 }, { published: 20, collected: 16 }),
    ]);
    const alert = result.alerts.find((entry) => entry.kind === 'PUBLISHED_DROP');
    expect(alert?.value).toBe(-PUBLISHED_DROP_RATIO);
  });

  it('HIGH_NO_SHOW needs ≥5 outcomes and rate > 20%', () => {
    const fires = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 7, noShow: 3 }), // 10 outcomes, 30%
    ]);
    expect(fires.alerts.some((entry) => entry.kind === 'HIGH_NO_SHOW')).toBe(true);

    const tooFew = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 3, noShow: 1 }), // 4 outcomes
    ]);
    expect(tooFew.alerts.some((entry) => entry.kind === 'HIGH_NO_SHOW')).toBe(false);
  });

  it('HIGH_NO_SHOW stays STRICT: exactly 20% (≥5 outcomes) does not fire', () => {
    const atBoundary = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 4, noShow: 1 }), // 5 outcomes, exactly 20%
    ]);
    expect(atBoundary.alerts.some((entry) => entry.kind === 'HIGH_NO_SHOW')).toBe(false);

    const justAbove = evaluateChainPerformance([
      venue('v1', { published: 20, collected: 7, noShow: 3 }), // 10 outcomes, 30%
    ]);
    expect(justAbove.alerts.some((entry) => entry.kind === 'HIGH_NO_SHOW')).toBe(true);
  });

  it('TOP_PERFORMER: best venue ≥5pp above the average; never when the field is flat', () => {
    // A 20/20=1.0, B 10/20=0.5 → chain 0.75, top A +0.25 → fires.
    const fires = evaluateChainPerformance([
      venue('a', { published: 20, collected: 20 }),
      venue('b', { published: 20, collected: 10 }),
    ]);
    const top = fires.alerts.find((entry) => entry.kind === 'TOP_PERFORMER');
    expect(top?.venueId).toBe('a');
    expect(top?.severity).toBe('positive');
    expect(top?.baseline).toBe(fires.chainSellThrough);

    // Two equal venues → nobody is above the average.
    const flat = evaluateChainPerformance([
      venue('a', { published: 20, collected: 16 }),
      venue('b', { published: 20, collected: 16 }),
    ]);
    expect(flat.alerts.some((entry) => entry.kind === 'TOP_PERFORMER')).toBe(false);
  });

  it('TOP_PERFORMER tie-break: equal top rates resolve to the smaller venueId, stable under reordering', () => {
    const result = evaluateChainPerformance([
      venue('b', { published: 20, collected: 20 }),
      venue('a', { published: 20, collected: 20 }),
      venue('c', { published: 20, collected: 10 }),
    ]);
    const top = result.alerts.find((entry) => entry.kind === 'TOP_PERFORMER');
    expect(top?.venueId).toBe('a');
  });

  it('alerts are ordered danger → warning → positive, ties broken by kind priority then magnitude then venueId', () => {
    const result = evaluateChainPerformance([
      venue('a', { published: 20, collected: 20 }), // top performer (positive)
      venue(
        'b',
        { published: 20, collected: 4, revenue: 2000 },
        { published: 20, collected: 20, revenue: 10000 },
      ), // below-chain + drop (danger) + revenue drop (warning)
    ]);
    expect(result.alerts.map((entry) => entry.kind)).toEqual([
      'SELL_THROUGH_BELOW_CHAIN',
      'SELL_THROUGH_DROP',
      'REVENUE_DROP',
      'TOP_PERFORMER',
    ]);
    expect(result.alerts.map((entry) => entry.venueId)).toEqual(['b', 'b', 'b', 'a']);
  });
});
