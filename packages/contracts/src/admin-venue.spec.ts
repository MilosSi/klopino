import {
  adminVenueDetailSchema,
  adminVenueListItemSchema,
  adminVenueListQuerySchema,
  adminVenueListResponseSchema,
  venueLifecycleRequestSchema,
  venueMetricsSchema,
  venueTrialAdjustRequestSchema,
} from './admin-venue';

const uuid1 = '018f9a1e-0000-7000-8000-000000000001';
const uuid2 = '018f9a1e-0000-7000-8000-000000000002';

describe('venueMetricsSchema', () => {
  const base = {
    noShowRate: 0.05,
    networkAvg: 0.03,
    provenFalseNoShows: 2,
    autoResolved: 5,
    reliabilityScore: 0.5,
    venueCancelCount: 4,
  };

  it('parses valid metrics', () => {
    expect(venueMetricsSchema.safeParse(base).success).toBe(true);
  });

  it('accepts a null reliabilityScore (no data yet)', () => {
    expect(venueMetricsSchema.safeParse({ ...base, reliabilityScore: null }).success).toBe(true);
  });

  it('rejects non-integer provenFalseNoShows', () => {
    expect(venueMetricsSchema.safeParse({ ...base, provenFalseNoShows: 2.5 }).success).toBe(false);
  });

  it('rejects non-integer autoResolved', () => {
    expect(venueMetricsSchema.safeParse({ ...base, autoResolved: 1.1 }).success).toBe(false);
  });

  it('parses a zero venueCancelCount', () => {
    expect(venueMetricsSchema.safeParse({ ...base, venueCancelCount: 0 }).success).toBe(true);
  });

  it('rejects a missing venueCancelCount', () => {
    const { venueCancelCount: _omit, ...rest } = base;
    void _omit;
    expect(venueMetricsSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a non-integer venueCancelCount', () => {
    expect(venueMetricsSchema.safeParse({ ...base, venueCancelCount: 1.5 }).success).toBe(false);
  });
});

describe('adminVenueListQuerySchema', () => {
  it('defaults to page 1, pageSize 12, name asc', () => {
    expect(adminVenueListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 12,
      sort: 'name',
      desc: false,
    });
  });

  it('coerces page/pageSize and desc from query strings', () => {
    const parsed = adminVenueListQuerySchema.parse({
      page: '2',
      pageSize: '20',
      sort: 'createdAt',
      desc: 'true',
    });
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(20);
    expect(parsed.sort).toBe('createdAt');
    expect(parsed.desc).toBe(true);
  });

  it('parses "false" as desc=false (never truthy-string coercion)', () => {
    expect(adminVenueListQuerySchema.parse({ desc: 'false' }).desc).toBe(false);
  });

  it('caps pageSize at 50 and rejects page 0', () => {
    expect(adminVenueListQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
    expect(adminVenueListQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('accepts q/status/chainId filters', () => {
    const parsed = adminVenueListQuerySchema.parse({
      q: 'pekara',
      status: 'SUSPENDED',
      chainId: uuid2,
    });
    expect(parsed.q).toBe('pekara');
    expect(parsed.status).toBe('SUSPENDED');
    expect(parsed.chainId).toBe(uuid2);
  });

  it('rejects an unknown status, sort field, oversized q and a non-uuid chainId', () => {
    expect(adminVenueListQuerySchema.safeParse({ status: 'CLOSED' }).success).toBe(false);
    expect(adminVenueListQuerySchema.safeParse({ sort: 'metrics' }).success).toBe(false);
    expect(adminVenueListQuerySchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
    expect(adminVenueListQuerySchema.safeParse({ chainId: '10' }).success).toBe(false);
  });
});

describe('adminVenueListItemSchema (v2 — no metrics in the list)', () => {
  const base = {
    id: uuid1,
    name: 'Pekara Centar',
    chainId: uuid2,
    chainName: 'Pekara Lanac',
    address: 'Knez Mihailova 5, Beograd',
    status: 'ACTIVE' as const,
    createdAt: new Date('2026-05-01T10:00:00Z'),
    trialEndsAt: null,
  };

  it('parses a valid venue list item', () => {
    expect(adminVenueListItemSchema.safeParse(base).success).toBe(true);
  });

  it('trialEndsAt is a mandatory nullable date — the „Probni period" column', () => {
    expect(
      adminVenueListItemSchema.safeParse({
        ...base,
        trialEndsAt: new Date('2026-12-01T00:00:00Z'),
      }).success,
    ).toBe(true);
    const { trialEndsAt: _omit, ...withoutTrial } = base;
    void _omit;
    expect(adminVenueListItemSchema.safeParse(withoutTrial).success).toBe(false);
  });

  it('accepts null chain fields (standalone venue rendering)', () => {
    expect(
      adminVenueListItemSchema.safeParse({ ...base, chainId: null, chainName: null }).success,
    ).toBe(true);
  });

  it('rejects an invalid venue status', () => {
    expect(adminVenueListItemSchema.safeParse({ ...base, status: 'UNKNOWN_STATUS' }).success).toBe(
      false,
    );
  });

  it('has NO metrics in the list shape (Pregled owns metrics)', () => {
    expect('metrics' in adminVenueListItemSchema.shape).toBe(false);
  });
});

describe('adminVenueListResponseSchema', () => {
  const item = {
    id: uuid1,
    name: 'Pekara Centar',
    chainId: uuid2,
    chainName: 'Pekara Lanac',
    address: 'Knez Mihailova 5, Beograd',
    status: 'ACTIVE' as const,
    createdAt: new Date('2026-05-01T10:00:00Z'),
    trialEndsAt: null,
  };
  const base = {
    items: [item],
    total: 1,
    statusCounts: { ACTIVE: 1, ONBOARDING: 0, SUSPENDED: 0, TERMINATED: 0 },
    page: 1,
    pageSize: 12,
  };

  it('parses a valid envelope', () => {
    expect(adminVenueListResponseSchema.safeParse(base).success).toBe(true);
  });

  it('requires all four statusCounts keys (filter pills)', () => {
    const { TERMINATED: _omit, ...counts } = base.statusCounts;
    void _omit;
    expect(adminVenueListResponseSchema.safeParse({ ...base, statusCounts: counts }).success).toBe(
      false,
    );
  });
});

describe('adminVenueDetailSchema (id/name/status + metrics + trialEndsAt)', () => {
  const metrics = {
    noShowRate: 0.04,
    networkAvg: 0.02,
    provenFalseNoShows: 0,
    autoResolved: 3,
    reliabilityScore: 0.2,
    venueCancelCount: 1,
  };
  const base = {
    id: uuid1,
    name: 'Pekara Centar',
    status: 'ACTIVE' as const,
    metrics,
    trialEndsAt: null,
  };

  it('parses a valid detail', () => {
    expect(adminVenueDetailSchema.safeParse(base).success).toBe(true);
  });

  it('trialEndsAt is a mandatory nullable date on the detail too', () => {
    expect(
      adminVenueDetailSchema.safeParse({ ...base, trialEndsAt: new Date('2026-11-01T00:00:00Z') })
        .success,
    ).toBe(true);
    const { trialEndsAt: _omit, ...withoutTrial } = base;
    void _omit;
    expect(adminVenueDetailSchema.safeParse(withoutTrial).success).toBe(false);
  });

  it('rejects an invalid venue status', () => {
    expect(adminVenueDetailSchema.safeParse({ ...base, status: 'UNKNOWN_STATUS' }).success).toBe(
      false,
    );
  });

  it('rejects a missing name', () => {
    const { name: _omit, ...rest } = base;
    void _omit;
    expect(adminVenueDetailSchema.safeParse(rest).success).toBe(false);
  });
});

describe('venueTrialAdjustRequestSchema', () => {
  it('coerces an ISO-string date (JSON wire) and keeps a Date', () => {
    const until = new Date('2026-12-31T00:00:00Z');
    expect(
      venueTrialAdjustRequestSchema.parse({ trialEndsAt: until.toISOString() }).trialEndsAt,
    ).toEqual(until);
    expect(venueTrialAdjustRequestSchema.parse({ trialEndsAt: until }).trialEndsAt).toEqual(until);
  });

  it('null clears the trial (never coerced into the epoch)', () => {
    expect(venueTrialAdjustRequestSchema.parse({ trialEndsAt: null }).trialEndsAt).toBeNull();
  });

  it('rejects a missing field and garbage input', () => {
    expect(venueTrialAdjustRequestSchema.safeParse({}).success).toBe(false);
    expect(venueTrialAdjustRequestSchema.safeParse({ trialEndsAt: 'sutra' }).success).toBe(false);
  });

  it('rejects implausible years (year 0013 must be impossible)', () => {
    expect(
      venueTrialAdjustRequestSchema.safeParse({ trialEndsAt: '0013-01-01T00:00:00.000Z' }).success,
    ).toBe(false);
    expect(
      venueTrialAdjustRequestSchema.safeParse({ trialEndsAt: '2103-01-01T00:00:00.000Z' }).success,
    ).toBe(false);
  });

  it('accepts a plausible near-future date and null', () => {
    expect(
      venueTrialAdjustRequestSchema.safeParse({ trialEndsAt: '2027-01-01T00:00:00.000Z' }).success,
    ).toBe(true);
    expect(venueTrialAdjustRequestSchema.safeParse({ trialEndsAt: null }).success).toBe(true);
  });
});

describe('venueLifecycleRequestSchema', () => {
  it('accepts an empty object (reason optional)', () => {
    expect(venueLifecycleRequestSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a reason within limit', () => {
    expect(venueLifecycleRequestSchema.safeParse({ reason: 'Repeated violations.' }).success).toBe(
      true,
    );
  });

  it('rejects a reason exceeding 2000 chars', () => {
    expect(venueLifecycleRequestSchema.safeParse({ reason: 'x'.repeat(2001) }).success).toBe(false);
  });
});
