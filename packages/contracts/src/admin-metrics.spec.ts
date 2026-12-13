import { describe, expect, it } from 'vitest';
import { adminMetricsResponseSchema } from './admin-metrics';

const VENUE = {
  venueId: '01890b2e-4c6a-7000-8000-000000000001',
  name: 'Pekara Ogled',
  chainName: 'Ogled lanac',
  status: 'ACTIVE',
  soldTotal: 90,
  noShowCount: 10,
  noShowRate: 0.1,
  redFlag: false,
  disputesOpen: 1,
  disputesProvenFalse: 0,
  disputesVenueFavour: 2,
  reliabilityScore: 0.05,
  rating: { avg: 4.6, count: 12 },
};

describe('adminMetricsResponseSchema (anti-fraud overview)', () => {
  it('accepts the full shape incl. the no-data venue (nulls)', () => {
    expect(
      adminMetricsResponseSchema.safeParse({
        networkNoShowRate: 0.08,
        redFlagCount: 0,
        venues: [
          VENUE,
          { ...VENUE, noShowRate: null, reliabilityScore: null, rating: null, redFlag: false },
        ],
      }).success,
    ).toBe(true);
  });
  it('rejects a missing redFlag / unknown status', () => {
    const { redFlag: _omit, ...withoutFlag } = VENUE;
    expect(
      adminMetricsResponseSchema.safeParse({
        networkNoShowRate: null,
        redFlagCount: 0,
        venues: [withoutFlag],
      }).success,
    ).toBe(false);
    expect(
      adminMetricsResponseSchema.safeParse({
        networkNoShowRate: null,
        redFlagCount: 0,
        venues: [{ ...VENUE, status: 'GHOST' }],
      }).success,
    ).toBe(false);
  });
});
