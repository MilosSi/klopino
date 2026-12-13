import { describe, expect, it } from 'vitest';
import {
  dailyOfferAdjustRequestSchema,
  dailyOfferListQuerySchema,
  dailyOfferPublishRequestSchema,
  venueDailyOfferResponseSchema,
} from './daily-offer';

describe('dailyOfferPublishRequestSchema — ad-hoc "objavi danas"', () => {
  it('accepts an empty body (count defaults to the template server-side)', () => {
    expect(dailyOfferPublishRequestSchema.safeParse({}).success).toBe(true);
  });

  it('strips the removed legacy top-level bagCountTotal (counts are per category)', () => {
    const parsed = dailyOfferPublishRequestSchema.safeParse({ bagCountTotal: 4 });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty('bagCountTotal');
    }
  });

  // ── per-category counts ────────────────────────────────────────────

  it('accepts per-category counts, including an explicit 0 (skip that category)', () => {
    expect(
      dailyOfferPublishRequestSchema.safeParse({
        counts: [
          { category: 'STANDARD', bagCountTotal: 5 },
          { category: 'GURMAN', bagCountTotal: 0 },
        ],
      }).success,
    ).toBe(true);
  });

  it('rejects an all-zero counts array — publishing nothing is not a publish', () => {
    const single = dailyOfferPublishRequestSchema.safeParse({
      counts: [{ category: 'STANDARD', bagCountTotal: 0 }],
    });
    expect(single.success).toBe(false);
    if (!single.success) {
      expect(single.error.issues[0]?.path).toEqual(['counts']);
    }
    expect(
      dailyOfferPublishRequestSchema.safeParse({
        counts: [
          { category: 'STANDARD', bagCountTotal: 0 },
          { category: 'GURMAN', bagCountTotal: 0 },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate categories in counts (one count per category)', () => {
    expect(
      dailyOfferPublishRequestSchema.safeParse({
        counts: [
          { category: 'STANDARD', bagCountTotal: 5 },
          { category: 'STANDARD', bagCountTotal: 3 },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects an empty counts array, unknown categories and negative counts', () => {
    expect(dailyOfferPublishRequestSchema.safeParse({ counts: [] }).success).toBe(false);
    expect(
      dailyOfferPublishRequestSchema.safeParse({
        counts: [{ category: 'MEGA', bagCountTotal: 1 }],
      }).success,
    ).toBe(false);
    expect(
      dailyOfferPublishRequestSchema.safeParse({
        counts: [{ category: 'PREMIUM', bagCountTotal: -1 }],
      }).success,
    ).toBe(false);
  });
});

describe('venueDailyOfferResponseSchema — category on every offer row', () => {
  const base = {
    id: '0192f0c0-0000-7000-8000-000000000001',
    venueId: '0192f0c0-0000-7000-8000-000000000002',
    date: '2026-08-04',
    bagCountTotal: 5,
    bagCountRemaining: 3,
    price: 400,
    windowStartUtc: new Date(),
    windowEndUtc: new Date(),
    status: 'PUBLISHED',
  };

  it('requires category (a categorized offer row is the only shape emitted)', () => {
    expect(venueDailyOfferResponseSchema.safeParse(base).success).toBe(false);
    expect(venueDailyOfferResponseSchema.safeParse({ ...base, category: 'GURMAN' }).success).toBe(
      true,
    );
  });

  it('rejects a category outside the platform ladder', () => {
    expect(venueDailyOfferResponseSchema.safeParse({ ...base, category: 'mega' }).success).toBe(
      false,
    );
  });
});

describe('dailyOfferAdjustRequestSchema', () => {
  it('accepts a plain count adjustment (no cancel flag)', () => {
    expect(dailyOfferAdjustRequestSchema.safeParse({ bagCountTotal: 5 }).success).toBe(true);
    expect(dailyOfferAdjustRequestSchema.safeParse({ bagCountTotal: 0 }).success).toBe(true);
  });

  it('accepts closing the day WITH cancelling existing reservations', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'VENUE_CLOSED',
      }).success,
    ).toBe(true);
  });

  it('rejects cancelReservations on a non-zero total (cancel means the day closes)', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({ bagCountTotal: 3, cancelReservations: true })
        .success,
    ).toBe(false);
  });

  it('tolerates an explicit cancelReservations:false at any total', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({ bagCountTotal: 3, cancelReservations: false })
        .success,
    ).toBe(true);
  });

  it('rejects cancelReservations:true without a cancelReason', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({ bagCountTotal: 0, cancelReservations: true })
        .success,
    ).toBe(false);
  });

  it('rejects a cancelReason on a plain adjust (cancelReservations not true) — caller bug', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 3,
        cancelReason: 'VENUE_CLOSED',
      }).success,
    ).toBe(false);
  });

  it('rejects cancelReason OTHER without a cancelNote', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'OTHER',
      }).success,
    ).toBe(false);
  });

  it('accepts cancelReason OTHER with a cancelNote', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'OTHER',
        cancelNote: 'Radnik je pogrešio.',
      }).success,
    ).toBe(true);
  });

  it('accepts a cancelNote of exactly 500 chars (the max)', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'OTHER',
        cancelNote: 'x'.repeat(500),
      }).success,
    ).toBe(true);
  });

  it('rejects a cancelNote longer than 500 chars', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'OTHER',
        cancelNote: 'x'.repeat(501),
      }).success,
    ).toBe(false);
  });

  it('rejects a lone cancelNote without a cancelReason (caller bug)', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({ bagCountTotal: 5, cancelNote: 'x' }).success,
    ).toBe(false);
  });

  it('accepts cancelReason VENUE_CLOSED with no note needed', () => {
    expect(
      dailyOfferAdjustRequestSchema.safeParse({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'VENUE_CLOSED',
      }).success,
    ).toBe(true);
  });
});

describe('dailyOfferListQuerySchema', () => {
  it('accepts an empty query (defaults to today server-side)', () => {
    expect(dailyOfferListQuerySchema.safeParse({}).success).toBe(true);
  });

  it('accepts an ISO calendar date', () => {
    expect(dailyOfferListQuerySchema.safeParse({ date: '2026-07-03' }).success).toBe(true);
  });

  it('rejects non-ISO dates and datetime strings', () => {
    expect(dailyOfferListQuerySchema.safeParse({ date: 'danas' }).success).toBe(false);
    expect(dailyOfferListQuerySchema.safeParse({ date: '03.07.2026' }).success).toBe(false);
    expect(dailyOfferListQuerySchema.safeParse({ date: '2026-07-03T10:00:00Z' }).success).toBe(
      false,
    );
  });
});
