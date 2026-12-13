import { describe, expect, it } from 'vitest';
import { overviewQuerySchema, overviewResponseSchema } from './overview';

describe('overviewQuerySchema (v2: one from–to range)', () => {
  it('requires a valid inclusive range; venue filter optional', () => {
    expect(overviewQuerySchema.safeParse({ from: '2026-07-01', to: '2026-07-12' }).success).toBe(
      true,
    );
    expect(overviewQuerySchema.safeParse({}).success).toBe(false);
  });

  it('rejects a reversed range and non-ISO dates', () => {
    expect(overviewQuerySchema.safeParse({ from: '2026-07-12', to: '2026-07-01' }).success).toBe(
      false,
    );
    expect(overviewQuerySchema.safeParse({ from: 'danas', to: '2026-07-01' }).success).toBe(false);
  });

  it('rejects ranges longer than a year', () => {
    expect(overviewQuerySchema.safeParse({ from: '2020-01-01', to: '2026-07-01' }).success).toBe(
      false,
    );
  });

  it('venueId must be a uuid', () => {
    expect(
      overviewQuerySchema.safeParse({ from: '2026-07-01', to: '2026-07-02', venueId: '10' })
        .success,
    ).toBe(false);
  });
});

describe('overviewResponseSchema', () => {
  it('accepts the full v2 shape (previous values, attention, per-day revenue)', () => {
    const result = overviewResponseSchema.safeParse({
      bagsSold: 12,
      bagsPublished: 15,
      revenue: 4800,
      pickupRate: 0.91,
      noShowRate: 0.09,
      sellThroughRate: 0.8,
      co2eSavedKg: 32.4,
      deltas: {
        bagsSold: 0.12,
        revenue: 0.1,
        pickupRate: 0.03,
        noShowRate: -0.01,
        sellThroughRate: 0.05,
      },
      previous: {
        bagsSold: 10,
        revenue: 4300,
        pickupRate: 0.88,
        noShowRate: 0.1,
        sellThroughRate: 0.75,
      },
      weekdayAverages: [3, 2, 2.5, 4, 5, 6.25, 0],
      window: {
        start: '2026-07-01',
        end: '2026-07-12',
        prevStart: '2026-06-19',
        prevEnd: '2026-06-30',
      },
      platformFeeMonth: { total: 1360, bagFees: 960, monthlyFees: 400 },
      attention: [
        { kind: 'NO_OFFER_TODAY', venueId: null, venueName: null, value: 3 },
        {
          kind: 'HIGH_NO_SHOW',
          venueId: '0192f0c0-0000-7000-8000-000000000001',
          venueName: 'Novi Beograd',
          value: 0.27,
        },
      ],
      trend: [{ date: '2026-07-04', bagsSold: 3, revenue: 1200 }],
      venuesToday: [
        {
          venueId: '0192f0c0-0000-7000-8000-000000000001',
          name: 'Vračar',
          published: 6,
          remaining: 2,
          reserved: 2,
          collected: 3,
          noShow: 1,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('rates and deltas are nullable (no outcomes / nothing to compare)', () => {
    const result = overviewResponseSchema.safeParse({
      bagsSold: 0,
      bagsPublished: 0,
      revenue: 0,
      pickupRate: null,
      noShowRate: null,
      sellThroughRate: null,
      co2eSavedKg: 0,
      deltas: {
        bagsSold: null,
        revenue: null,
        pickupRate: null,
        noShowRate: null,
        sellThroughRate: null,
      },
      previous: {
        bagsSold: 0,
        revenue: 0,
        pickupRate: null,
        noShowRate: null,
        sellThroughRate: null,
      },
      weekdayAverages: [0, 0, 0, 0, 0, 0, 0],
      window: {
        start: '2026-07-04',
        end: '2026-07-04',
        prevStart: '2026-07-03',
        prevEnd: '2026-07-03',
      },
      platformFeeMonth: { total: 0, bagFees: 0, monthlyFees: 0 },
      attention: [],
      trend: [],
      venuesToday: [],
    });
    expect(result.success).toBe(true);
  });

  it('rejects an unknown attention kind (typed list, no free-form strings)', () => {
    expect(
      overviewResponseSchema.shape.attention.element.safeParse({
        kind: 'SOMETHING_ELSE',
        venueId: null,
        venueName: null,
        value: null,
      }).success,
    ).toBe(false);
  });
});
