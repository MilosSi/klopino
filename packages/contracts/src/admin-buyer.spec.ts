import {
  adminBuyerDetailSchema,
  adminBuyerListItemSchema,
  adminBuyerListQuerySchema,
  adminBuyerListResponseSchema,
  buyerBanRequestSchema,
} from './admin-buyer';

const uuid1 = '018f9a1e-0000-7000-8000-000000000001';
const uuid2 = '018f9a1e-0000-7000-8000-000000000002';

const uuid3 = '018f9a1e-0000-7000-8000-000000000003';
const uuid4 = '018f9a1e-0000-7000-8000-000000000004';
const uuid5 = '018f9a1e-0000-7000-8000-000000000005';

describe('adminBuyerDetailSchema', () => {
  const v1 = {
    id: uuid1,
    phoneMasked: '+3816•••••12',
    status: 'ACTIVE' as const,
    banExpiresAt: null,
    activeStrikes: 1,
    recentOutcomes: [
      {
        reservationId: uuid2,
        status: 'COLLECTED' as const,
        date: '2026-06-01',
        venueName: 'Pekara',
        code: '1234',
      },
    ],
  };
  const base = {
    ...v1,
    stats: { totalReservations: 7, collected: 4, noShows: 2, cancels: 1 },
    topVenues: [{ venueName: 'Pekara', collectedCount: 4, lastCollectedAt: '2026-06-01' }],
    name: 'Kupac',
    email: 'kupac@test.local',
    emailVerified: true,
    memberSince: new Date('2026-01-01T00:00:00Z'),
    savedMealsCount: 3,
    effectiveStatus: 'ACTIVE' as const,
    banContext: null,
    strikes: [
      {
        id: uuid3,
        reason: 'NO_SHOW' as const,
        at: new Date('2026-06-01T10:00:00Z'),
        expiresAt: new Date('2026-08-30T10:00:00Z'),
      },
    ],
    banThreshold: 2,
    activeReservations: [
      {
        id: uuid4,
        code: '1234',
        status: 'RESERVED' as const,
        venueName: 'Pekara',
        venueAddress: 'Bulevar 1',
        date: '2026-06-02',
        windowStartUtc: new Date('2026-06-02T17:30:00Z'),
        windowEndUtc: new Date('2026-06-02T18:30:00Z'),
        price: 400,
      },
    ],
    lastRatings: [
      {
        stars: 5,
        venueName: 'Pekara',
        date: new Date('2026-06-01T20:00:00Z'),
        countsNow: true,
      },
    ],
    priorityTokens: [
      {
        id: uuid5,
        source: 'DISPUTE_WON' as const,
        expiresAt: new Date('2026-07-01T00:00:00Z'),
        target: null,
      },
    ],
  };

  it('parses a valid buyer detail (v2)', () => {
    expect(adminBuyerDetailSchema.safeParse(base).success).toBe(true);
  });

  it('rejects a v1 payload missing the v2 blocks', () => {
    expect(adminBuyerDetailSchema.safeParse(v1).success).toBe(false);
  });

  it('rejects an invalid effectiveStatus', () => {
    expect(adminBuyerDetailSchema.safeParse({ ...base, effectiveStatus: 'PAUSED' }).success).toBe(
      false,
    );
  });

  it('accepts a banContext with null byName (system auto-ban)', () => {
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        status: 'BANNED',
        effectiveStatus: 'BANNED',
        banContext: {
          reason: null,
          byName: null,
          at: new Date('2026-06-01T00:00:00Z'),
        },
      }).success,
    ).toBe(true);
  });

  it('rejects an invalid strike reason', () => {
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        strikes: [{ ...base.strikes[0], reason: 'BAD' }],
      }).success,
    ).toBe(false);
  });

  it('accepts a banned buyer with banExpiresAt', () => {
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        status: 'BANNED',
        banExpiresAt: new Date('2026-12-31T00:00:00Z'),
      }).success,
    ).toBe(true);
  });

  it('rejects an invalid buyer status', () => {
    expect(adminBuyerDetailSchema.safeParse({ ...base, status: 'SUSPENDED' }).success).toBe(false);
  });

  it('rejects a non-integer activeStrikes', () => {
    expect(adminBuyerDetailSchema.safeParse({ ...base, activeStrikes: 1.5 }).success).toBe(false);
  });

  it('rejects an invalid reservation status in recentOutcomes', () => {
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        recentOutcomes: [
          { reservationId: uuid2, status: 'BAD', date: '2026-06-01', venueName: 'P', code: '1' },
        ],
      }).success,
    ).toBe(false);
  });

  it('requires venueName and code on every recent outcome (the „gde i kada" view)', () => {
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        recentOutcomes: [{ reservationId: uuid2, status: 'COLLECTED', date: '2026-06-01' }],
      }).success,
    ).toBe(false);
  });

  it('requires the stats block with integer buckets', () => {
    const { stats: _dropped, ...withoutStats } = base;
    expect(adminBuyerDetailSchema.safeParse(withoutStats).success).toBe(false);
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        stats: { ...base.stats, collected: 1.5 },
      }).success,
    ).toBe(false);
  });

  it('requires topVenues rows to carry venueName, collectedCount and lastCollectedAt', () => {
    expect(
      adminBuyerDetailSchema.safeParse({
        ...base,
        topVenues: [{ venueName: 'Pekara', collectedCount: 4 }],
      }).success,
    ).toBe(false);
    expect(adminBuyerDetailSchema.safeParse({ ...base, topVenues: [] }).success).toBe(true);
  });
});

describe('adminBuyerListQuerySchema', () => {
  it('accepts an empty query — browse-all is intended', () => {
    const parsed = adminBuyerListQuerySchema.parse({});
    expect(parsed.q).toBeUndefined();
    expect(parsed.status).toBeUndefined();
    expect(parsed.sort).toBe('memberSince');
    expect(parsed.desc).toBe(true);
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(12);
  });

  it('accepts status/sort/desc filters and coerces page/pageSize', () => {
    const parsed = adminBuyerListQuerySchema.parse({
      q: 'ana',
      status: 'BANNED',
      sort: 'savedMeals',
      desc: 'false',
      page: '2',
      pageSize: '20',
    });
    expect(parsed.status).toBe('BANNED');
    expect(parsed.sort).toBe('savedMeals');
    expect(parsed.desc).toBe(false);
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(20);
  });

  it('rejects an unknown status or sort', () => {
    expect(adminBuyerListQuerySchema.safeParse({ status: 'PAUSED' }).success).toBe(false);
    expect(adminBuyerListQuerySchema.safeParse({ sort: 'email' }).success).toBe(false);
  });

  it('caps pageSize at 50 and rejects a q over 200 chars', () => {
    expect(adminBuyerListQuerySchema.safeParse({ pageSize: 51 }).success).toBe(false);
    expect(adminBuyerListQuerySchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
  });
});

describe('adminBuyerListItemSchema / response', () => {
  const item = {
    id: uuid1,
    name: 'Kupac',
    email: 'kupac@test.local',
    phoneMasked: '+3816•••••12',
    status: 'ACTIVE' as const,
    effectiveStatus: 'ACTIVE' as const,
    banExpiresAt: null,
    memberSince: new Date('2026-01-01T00:00:00Z'),
    savedMealsCount: 3,
    activeStrikes: 1,
  };

  it('requires effectiveStatus (the ban rule is server math, never client-derived)', () => {
    const { effectiveStatus: _dropped, ...withoutEffective } = item;
    expect(adminBuyerListItemSchema.safeParse(withoutEffective).success).toBe(false);
  });

  it('requires the table columns savedMealsCount and activeStrikes as integers', () => {
    const { savedMealsCount: _meals, ...withoutMeals } = item;
    expect(adminBuyerListItemSchema.safeParse(withoutMeals).success).toBe(false);
    expect(adminBuyerListItemSchema.safeParse({ ...item, activeStrikes: 0.5 }).success).toBe(false);
  });

  it('parses a valid list item and envelope with effective statusCounts', () => {
    expect(adminBuyerListItemSchema.safeParse(item).success).toBe(true);
    expect(
      adminBuyerListResponseSchema.safeParse({
        items: [item],
        total: 1,
        statusCounts: { ACTIVE: 1, BANNED: 0 },
        page: 1,
        pageSize: 12,
      }).success,
    ).toBe(true);
  });

  it('requires statusCounts on the envelope (the filter pills)', () => {
    expect(
      adminBuyerListResponseSchema.safeParse({
        items: [item],
        total: 1,
        page: 1,
        pageSize: 12,
      }).success,
    ).toBe(false);
  });

  it('NEVER lets a raw phone through — an extra `phone` key is stripped', () => {
    const parsed = adminBuyerListItemSchema.parse({
      ...item,
      phone: '+381601234567',
    });
    expect('phone' in parsed).toBe(false);
  });
});

describe('buyerBanRequestSchema', () => {
  it('accepts a valid ban request with reason', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: 'Repeated no-shows.' }).success).toBe(true);
  });

  it('accepts optional days within limit', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: 'Fraud attempt.', days: 30 }).success).toBe(
      true,
    );
  });

  it('rejects an empty reason', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: '' }).success).toBe(false);
  });

  it('rejects a reason exceeding 2000 chars', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('rejects days = 0 (must be positive)', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: 'Fraud.', days: 0 }).success).toBe(false);
  });

  it('rejects days exceeding 3650', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: 'Fraud.', days: 3651 }).success).toBe(false);
  });

  it('rejects non-integer days', () => {
    expect(buyerBanRequestSchema.safeParse({ reason: 'Fraud.', days: 30.5 }).success).toBe(false);
  });
});
