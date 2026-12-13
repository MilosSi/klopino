import {
  chainContactEmailSchema,
  chainPibSchema,
  adminChainDetailSchema,
  adminChainListItemSchema,
  adminChainListQuerySchema,
  adminChainListResponseSchema,
  adminChainLogoResponseSchema,
  adminChainLogoUpdateRequestSchema,
  chainCreateRequestSchema,
  chainPricingSchema,
  chainPricingUpdateRequestSchema,
  chainPricingValuesSchema,
  chainResponseSchema,
  chainSettingsResponseSchema,
  chainSettingsUpdateRequestSchema,
  chainTerminateRequestSchema,
  chainTrialUpdateRequestSchema,
} from './chain';
import { afterEach, vi } from 'vitest';

const validChain = {
  name: 'Pekara Lanac',
  pib: '123456789',
  registrationNumber: 'BD-001',
  bagFee: 80,
  monthlyFeePerVenue: 2000,
  firstOwner: {
    email: 'owner@lanac.test',
    name: 'Marko Marković',
  },
};

describe('chainCreateRequestSchema — firstOwner (invite flow, no password)', () => {
  it('parses a valid chain create request with firstOwner { email, name }', () => {
    expect(chainCreateRequestSchema.safeParse(validChain).success).toBe(true);
  });

  it('rejects a missing firstOwner', () => {
    const { firstOwner: _omit, ...rest } = validChain;
    void _omit;
    expect(chainCreateRequestSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects an invalid firstOwner email', () => {
    expect(
      chainCreateRequestSchema.safeParse({
        ...validChain,
        firstOwner: { ...validChain.firstOwner, email: 'not-an-email' },
      }).success,
    ).toBe(false);
  });

  it('strips a client-supplied password — the owner sets it via the e-mail link only', () => {
    const parsed = chainCreateRequestSchema.parse({
      ...validChain,
      firstOwner: { ...validChain.firstOwner, password: 'sneaky-pass-123' },
    });
    expect('password' in parsed.firstOwner).toBe(false);
  });

  it('rejects an empty firstOwner name', () => {
    expect(
      chainCreateRequestSchema.safeParse({
        ...validChain,
        firstOwner: { ...validChain.firstOwner, name: '' },
      }).success,
    ).toBe(false);
  });
});

// ---- admin Lanci list/detail + effective-dated pricing ----

const pricingValues = {
  feeModel: 'FIXED' as const,
  bagFee: 80,
  bagFeePercentBp: null,
  monthlyFeePerVenue: 1200,
  validFromPeriod: '2026-07',
};
const percentValues = {
  feeModel: 'PERCENT' as const,
  bagFee: null,
  bagFeePercentBp: 1500,
  monthlyFeePerVenue: 1500,
  validFromPeriod: '2026-08',
};

describe('chainPricingSchema', () => {
  const base = {
    current: pricingValues,
    pending: percentValues,
    history: [percentValues, pricingValues],
    nextPeriod: '2026-08',
  };

  it('a PERCENT row carries bp and a null bagFee; a FIXED row the reverse', () => {
    expect(chainPricingValuesSchema.safeParse(percentValues).success).toBe(true);
    expect(chainPricingValuesSchema.safeParse(pricingValues).success).toBe(true);
    expect(chainPricingValuesSchema.safeParse({ ...percentValues, bagFee: 80 }).success).toBe(
      false,
    );
    expect(chainPricingValuesSchema.safeParse({ ...pricingValues, bagFee: null }).success).toBe(
      false,
    );
  });

  it('parses current + pending + history', () => {
    expect(chainPricingSchema.safeParse(base).success).toBe(true);
  });

  it('accepts a null pending (no scheduled change)', () => {
    expect(chainPricingSchema.safeParse({ ...base, pending: null }).success).toBe(true);
  });

  it('rejects a malformed validFromPeriod', () => {
    expect(
      chainPricingSchema.safeParse({
        ...base,
        current: { ...pricingValues, validFromPeriod: '07-2026' },
      }).success,
    ).toBe(false);
  });
});

describe('chainPricingUpdateRequestSchema', () => {
  it('accepts positive integer minor units', () => {
    expect(
      chainPricingUpdateRequestSchema.safeParse({ bagFee: 90, monthlyFeePerVenue: 1500 }).success,
    ).toBe(true);
  });

  it('rejects zero, negative, float and missing values', () => {
    expect(
      chainPricingUpdateRequestSchema.safeParse({ bagFee: 0, monthlyFeePerVenue: 1500 }).success,
    ).toBe(false);
    expect(
      chainPricingUpdateRequestSchema.safeParse({ bagFee: -80, monthlyFeePerVenue: 1500 }).success,
    ).toBe(false);
    expect(
      chainPricingUpdateRequestSchema.safeParse({ bagFee: 80.5, monthlyFeePerVenue: 1500 }).success,
    ).toBe(false);
    expect(chainPricingUpdateRequestSchema.safeParse({ bagFee: 80 }).success).toBe(false);
  });

  it('either/or: FIXED needs bagFee and no bp; PERCENT needs bp 1..10000 and no bagFee', () => {
    const ok = (v: unknown) => chainPricingUpdateRequestSchema.safeParse(v).success;
    expect(ok({ feeModel: 'FIXED', bagFee: 90, monthlyFeePerVenue: 1500 })).toBe(true);
    expect(
      ok({ feeModel: 'FIXED', bagFee: 90, bagFeePercentBp: null, monthlyFeePerVenue: 1500 }),
    ).toBe(true);
    expect(ok({ feeModel: 'PERCENT', bagFeePercentBp: 1500, monthlyFeePerVenue: 1500 })).toBe(true);
    expect(
      ok({ feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: 1, monthlyFeePerVenue: 1500 }),
    ).toBe(true);
    expect(ok({ feeModel: 'PERCENT', bagFeePercentBp: 10000, monthlyFeePerVenue: 1500 })).toBe(
      true,
    );
    // FIXED without bagFee / with a bp
    expect(ok({ feeModel: 'FIXED', monthlyFeePerVenue: 1500 })).toBe(false);
    expect(
      ok({ feeModel: 'FIXED', bagFee: 90, bagFeePercentBp: 1500, monthlyFeePerVenue: 1500 }),
    ).toBe(false);
    // PERCENT with bagFee / without bp / out of range / float
    expect(
      ok({ feeModel: 'PERCENT', bagFee: 90, bagFeePercentBp: 1500, monthlyFeePerVenue: 1500 }),
    ).toBe(false);
    expect(ok({ feeModel: 'PERCENT', monthlyFeePerVenue: 1500 })).toBe(false);
    expect(ok({ feeModel: 'PERCENT', bagFeePercentBp: 0, monthlyFeePerVenue: 1500 })).toBe(false);
    expect(ok({ feeModel: 'PERCENT', bagFeePercentBp: 10001, monthlyFeePerVenue: 1500 })).toBe(
      false,
    );
    expect(ok({ feeModel: 'PERCENT', bagFeePercentBp: 12.5, monthlyFeePerVenue: 1500 })).toBe(
      false,
    );
    expect(ok({ feeModel: 'BOTH', bagFee: 90, monthlyFeePerVenue: 1500 })).toBe(false);
  });

  it('feeModel defaults to FIXED when omitted (legacy payload shape)', () => {
    const parsed = chainPricingUpdateRequestSchema.parse({ bagFee: 90, monthlyFeePerVenue: 1500 });
    expect(parsed).toEqual({
      feeModel: 'FIXED',
      bagFee: 90,
      bagFeePercentBp: null,
      monthlyFeePerVenue: 1500,
    });
  });
});

describe('chainCreateRequestSchema — fee model', () => {
  it('accepts a PERCENT chain and rejects the mixed shape', () => {
    const { bagFee: _omit, ...rest } = validChain;
    void _omit;
    expect(
      chainCreateRequestSchema.safeParse({ ...rest, feeModel: 'PERCENT', bagFeePercentBp: 1500 })
        .success,
    ).toBe(true);
    expect(
      chainCreateRequestSchema.safeParse({
        ...validChain,
        feeModel: 'PERCENT',
        bagFeePercentBp: 1500,
      }).success,
    ).toBe(false);
    expect(chainCreateRequestSchema.safeParse({ ...rest, feeModel: 'FIXED' }).success).toBe(false);
  });
});

describe('adminChainListQuerySchema', () => {
  it('defaults to page 1, pageSize 12, name sort', () => {
    expect(adminChainListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 12,
      sort: 'name',
    });
  });

  it('accepts q and the noShowRate sort; caps pageSize at 50', () => {
    const parsed = adminChainListQuerySchema.parse({
      q: 'pekara',
      sort: 'noShowRate',
      page: '2',
      pageSize: '20',
    });
    expect(parsed).toEqual({ q: 'pekara', sort: 'noShowRate', page: 2, pageSize: 20 });
    expect(adminChainListQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
    expect(adminChainListQuerySchema.safeParse({ sort: 'venueCount' }).success).toBe(false);
  });
});

describe('adminChainListItemSchema', () => {
  const item = {
    id: '018f9a1e-0000-7000-8000-000000000001',
    name: 'Pekara Lanac',
    pib: '123456789',
    status: 'ACTIVE' as const,
    ownerEmail: 'gazda@lanac.test',
    venueCount: 3,
    soldTotal: 120,
    noShowRate: 0.08,
    noShowFlagged: false,
    noShowCount: 10,
    feeModel: 'FIXED' as const,
    bagFee: 80,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 1200,
  };

  it('parses a valid list item', () => {
    expect(adminChainListItemSchema.safeParse(item).success).toBe(true);
    expect(
      adminChainListItemSchema.safeParse({
        ...item,
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
      }).success,
    ).toBe(true);
  });

  it('accepts TERMINATED status and null ownerEmail/noShowRate', () => {
    expect(
      adminChainListItemSchema.safeParse({
        ...item,
        status: 'TERMINATED',
        ownerEmail: null,
        noShowRate: null,
      }).success,
    ).toBe(true);
  });

  it('envelope: items + total + page + pageSize', () => {
    expect(
      adminChainListResponseSchema.safeParse({
        items: [item],
        total: 1,
        page: 1,
        pageSize: 12,
      }).success,
    ).toBe(true);
  });
});

describe('adminChainDetailSchema', () => {
  const detail = {
    chain: {
      id: '018f9a1e-0000-7000-8000-000000000001',
      name: 'Pekara Lanac',
      pib: '123456789',
      registrationNumber: 'BD-001',
      status: 'ACTIVE' as const,
      createdAt: new Date('2026-01-10T09:00:00Z'),
      logoUrl: null,
      // Contact + billing prefill the admin edit form.
      contactEmail: 'kontakt@lanac.test',
      contactPhone: '+381 11 123 456',
      billingEmail: 'racuni@lanac.test',
    },
    kpi: {
      venueCounts: { ACTIVE: 2, ONBOARDING: 1, SUSPENDED: 0, TERMINATED: 0 },
      soldTotal30d: 40,
      noShowCount30d: 2,
      noShowRate30d: 2 / 42,
      disputesProvenFalse: 1,
      terminationThreshold: 2,
      currentPeriod: '2026-07',
      disputesOpen: 0,
      currentPeriodInvoiceTotal: 4600,
    },
    redFlag: {
      above25: false,
      worstVenue: {
        id: '018f9a1e-0000-7000-8000-000000000002',
        name: 'Pekara Centar',
        noShowRate: 0.1,
      },
    },
    pricing: {
      current: pricingValues,
      pending: null,
      history: [pricingValues],
      nextPeriod: '2026-08',
    },
    trial: { trialDays: 30, trialStartMode: 'FIRST_PUBLISH' as const, trialUntil: null },
    owner: {
      name: 'Marko Marković',
      email: 'gazda@lanac.test',
      passwordSetAt: new Date('2026-01-11T10:00:00Z'),
    },
    venues: [
      {
        id: '018f9a1e-0000-7000-8000-000000000002',
        name: 'Pekara Centar',
        address: 'Knez Mihailova 5',
        status: 'ACTIVE' as const,
        soldTotal30d: 40,
        noShowRate30d: 0.1,
        noShowFlagged: false,
        noShowCount30d: 2,
        createdAt: new Date('2026-01-10T09:30:00Z'),
      },
    ],
  };

  it('parses the full detail', () => {
    expect(adminChainDetailSchema.safeParse(detail).success).toBe(true);
  });

  it('accepts null invoice total, null worstVenue, null owner and null passwordSetAt', () => {
    expect(
      adminChainDetailSchema.safeParse({
        ...detail,
        kpi: { ...detail.kpi, currentPeriodInvoiceTotal: null, noShowRate30d: null },
        redFlag: { above25: false, worstVenue: null },
        owner: null,
      }).success,
    ).toBe(true);
    // A chain may carry no contacts at all — the edit form renders empty fields.
    expect(
      adminChainDetailSchema.safeParse({
        ...detail,
        chain: {
          ...detail.chain,
          contactEmail: null,
          contactPhone: null,
          billingEmail: null,
        },
      }).success,
    ).toBe(true);
    expect(
      adminChainDetailSchema.safeParse({
        ...detail,
        owner: { ...detail.owner, passwordSetAt: null },
      }).success,
    ).toBe(true);
  });

  it('carries the trial block (days + start mode + nullable fixed date)', () => {
    expect(
      adminChainDetailSchema.safeParse({
        ...detail,
        trial: {
          trialDays: 0,
          trialStartMode: 'ACTIVATION',
          trialUntil: new Date('2027-01-01T00:00:00Z'),
        },
      }).success,
    ).toBe(true);
    // The block is mandatory — the admin UI always renders the read-only line.
    const { trial: _omitted, ...withoutTrial } = detail;
    expect(adminChainDetailSchema.safeParse(withoutTrial).success).toBe(false);
    // An unknown start mode never crosses the boundary.
    expect(
      adminChainDetailSchema.safeParse({
        ...detail,
        trial: { ...detail.trial, trialStartMode: 'SIGNUP' },
      }).success,
    ).toBe(false);
  });

  it('carries NO credential/token material anywhere in the shape (PII whitelist)', () => {
    // ownerEmail/owner.email are intended admin-facing data; hashes and reset
    // tokens must be unrepresentable by construction.
    const keys = JSON.stringify(Object.keys(adminChainDetailSchema.shape));
    expect(keys).not.toContain('passwordHash');
    expect(keys).not.toContain('token');
    const ownerKeys = Object.keys(adminChainDetailSchema.shape.owner.unwrap().shape);
    expect(ownerKeys).toEqual(['name', 'email', 'passwordSetAt']);
  });

  it('chain block carries logoUrl (presigned-or-null; never a storage key field)', () => {
    expect(
      adminChainDetailSchema.safeParse({
        ...detail,
        chain: { ...detail.chain, logoUrl: 'https://storage.example/presigned' },
      }).success,
    ).toBe(true);
    // Missing logoUrl fails: presign-or-null is an explicit contract, not an
    // optional afterthought.
    const { logoUrl: _omitted, ...chainWithout } = detail.chain;
    expect(adminChainDetailSchema.safeParse({ ...detail, chain: chainWithout }).success).toBe(
      false,
    );
    const chainKeys = Object.keys(adminChainDetailSchema.shape.chain.shape);
    expect(chainKeys).not.toContain('logoKey');
  });
});

describe('adminChainLogoUpdateRequestSchema / adminChainLogoResponseSchema', () => {
  it('accepts a storage key to set and null to clear — logoKey is mandatory', () => {
    expect(
      adminChainLogoUpdateRequestSchema.safeParse({ logoKey: 'chain-logos/c1/x.png' }).success,
    ).toBe(true);
    expect(adminChainLogoUpdateRequestSchema.safeParse({ logoKey: null }).success).toBe(true);
    expect(adminChainLogoUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(adminChainLogoUpdateRequestSchema.safeParse({ logoKey: '' }).success).toBe(false);
  });

  it('response exposes ONLY the presigned URL (or null) — no storage keys leak', () => {
    expect(adminChainLogoResponseSchema.safeParse({ logoUrl: 'https://x/y' }).success).toBe(true);
    expect(adminChainLogoResponseSchema.safeParse({ logoUrl: null }).success).toBe(true);
    expect(Object.keys(adminChainLogoResponseSchema.shape)).toEqual(['logoUrl']);
  });
});

describe('chainTrialUpdateRequestSchema', () => {
  const FUTURE = new Date(Date.now() + 30 * 24 * 3600_000);
  const PAST = new Date(Date.now() - 24 * 3600_000);
  const base = { trialDays: 30, trialStartMode: 'FIRST_PUBLISH' as const, trialUntil: null };

  it('accepts days 0..365, both start modes and a null fixed date', () => {
    expect(chainTrialUpdateRequestSchema.safeParse(base).success).toBe(true);
    expect(chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 0 }).success).toBe(true);
    expect(chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 365 }).success).toBe(true);
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialStartMode: 'ACTIVATION' }).success,
    ).toBe(true);
    // null stays null — never coerced into the epoch.
    expect(chainTrialUpdateRequestSchema.parse(base).trialUntil).toBeNull();
  });

  it('rejects 366, −1, non-integer days and an unknown start mode', () => {
    expect(chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 366 }).success).toBe(
      false,
    );
    expect(chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: -1 }).success).toBe(false);
    expect(chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 14.5 }).success).toBe(
      false,
    );
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialStartMode: 'SIGNUP' }).success,
    ).toBe(false);
  });

  it('coerces an ISO-string trialUntil into a Date (JSON wire)', () => {
    const parsed = chainTrialUpdateRequestSchema.parse({
      ...base,
      trialDays: 0,
      trialUntil: FUTURE.toISOString(),
    });
    expect(parsed.trialUntil?.getTime()).toBe(FUTURE.getTime());
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: 'not-a-date' }).success,
    ).toBe(false);
  });

  it('applyToExistingVenues is valid ONLY together with a FUTURE trialUntil', () => {
    expect(
      chainTrialUpdateRequestSchema.safeParse({
        ...base,
        trialDays: 0,
        trialUntil: FUTURE,
        applyToExistingVenues: true,
      }).success,
    ).toBe(true);
    // No date → nothing to bulk-apply.
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, applyToExistingVenues: true }).success,
    ).toBe(false);
    // A past date would silently END every venue's trial — refused.
    expect(
      chainTrialUpdateRequestSchema.safeParse({
        ...base,
        trialDays: 0,
        trialUntil: PAST,
        applyToExistingVenues: true,
      }).success,
    ).toBe(false);
    // `false` is inert regardless of the date.
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, applyToExistingVenues: false }).success,
    ).toBe(true);
  });

  it('no-resurrection: a fixed trialUntil requires trialDays 0, both directions', () => {
    // A nonzero day count alongside a fixed date would silently resurrect the
    // day-count default once the fixed date passes — refused.
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 30, trialUntil: FUTURE })
        .success,
    ).toBe(false);
    // trialDays 0 + a fixed date is the UI's only shape for UNTIL mode.
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 0, trialUntil: FUTURE })
        .success,
    ).toBe(true);
    // A null trialUntil never triggers the rule regardless of trialDays.
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialDays: 30, trialUntil: null }).success,
    ).toBe(true);
  });
});

describe('trial date bounds (year 0013 must be impossible)', () => {
  const base = { trialDays: 0, trialStartMode: 'FIRST_PUBLISH' as const };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects a mistyped ancient year on chainTrialUpdateRequestSchema', () => {
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '0013-01-01T00:00:00.000Z' })
        .success,
    ).toBe(false);
  });

  it('rejects a far-future year', () => {
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2103-01-01T00:00:00.000Z' })
        .success,
    ).toBe(false);
  });

  it('accepts a plausible near-future date and null', () => {
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2027-01-01T00:00:00.000Z' })
        .success,
    ).toBe(true);
    expect(chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: null }).success).toBe(
      true,
    );
  });

  it('accepts exactly the min-bound instant and rejects one millisecond before it', () => {
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2026-01-01T00:00:00.000Z' })
        .success,
    ).toBe(true);
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2025-12-31T23:59:59.999Z' })
        .success,
    ).toBe(false);
  });

  it('the max bound is relative to Date.now(), not a fixed calendar year', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-24T00:00:00.000Z'));
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2029-08-20T00:00:00.000Z' })
        .success,
    ).toBe(true);
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2029-09-01T00:00:00.000Z' })
        .success,
    ).toBe(false);

    // One year later, the same 2029-09-01 date is now within the 3-year window.
    vi.setSystemTime(new Date('2027-08-24T00:00:00.000Z'));
    expect(
      chainTrialUpdateRequestSchema.safeParse({ ...base, trialUntil: '2029-09-01T00:00:00.000Z' })
        .success,
    ).toBe(true);
  });
});

describe('chainCreateRequestSchema trial fields', () => {
  it('default to the platform defaults', () => {
    const parsed = chainCreateRequestSchema.parse(validChain);
    expect(parsed.trialDays).toBe(30);
    expect(parsed.trialStartMode).toBe('FIRST_PUBLISH');
    expect(parsed.trialUntil).toBeNull();
  });

  it('a fixed trialUntil requires trialDays 0 (no silent resurrection)', () => {
    expect(
      chainCreateRequestSchema.safeParse({
        ...validChain,
        trialDays: 30,
        trialUntil: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      chainCreateRequestSchema.safeParse({
        ...validChain,
        trialDays: 0,
        trialUntil: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(true);
  });
});

describe('chainTerminateRequestSchema', () => {
  it('reason is schema-optional (the UI enforces it), capped at 2000', () => {
    expect(chainTerminateRequestSchema.safeParse({}).success).toBe(true);
    expect(chainTerminateRequestSchema.safeParse({ reason: 'Prevara.' }).success).toBe(true);
    expect(chainTerminateRequestSchema.safeParse({ reason: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('chainResponseSchema — whitelist', () => {
  const row = {
    id: '018f9a1e-0000-7000-8000-000000000000',
    name: 'Pekara Lanac',
    pib: '123456789',
    registrationNumber: 'BD-001',
    logoUrl: null,
    status: 'ACTIVE' as const,
    feeModel: 'FIXED' as const,
    bagFee: 80,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 1200,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('accepts the whitelisted chain shape', () => {
    expect(chainResponseSchema.safeParse(row).success).toBe(true);
  });

  it('strips the internal deletedAt column (whitelist by .pick)', () => {
    const parsed = chainResponseSchema.parse({ ...row, deletedAt: new Date() });
    expect('deletedAt' in parsed).toBe(false);
  });
});

describe('chainSettingsResponseSchema — the owner-facing settings whitelist', () => {
  const settings = {
    id: '018f9a1e-0000-7000-8000-000000000000',
    name: 'Pekara Primer',
    pib: '123456789',
    contactEmail: null,
    contactPhone: null,
    logoUrl: null,
    feeModel: 'FIXED' as const,
    bagFee: 80,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 1000,
  };

  it('accepts the settings shape with nullable contacts and presigned logoUrl', () => {
    expect(chainSettingsResponseSchema.safeParse(settings).success).toBe(true);
    expect(
      chainSettingsResponseSchema.safeParse({
        ...settings,
        contactEmail: 'gazda@pekaraprimer.test',
        contactPhone: '+381601234567',
        logoUrl: 'https://s/logo.png?sig=x',
      }).success,
    ).toBe(true);
  });

  it('strips internals (status, registrationNumber, timestamps) by construction', () => {
    const parsed = chainSettingsResponseSchema.parse({
      ...settings,
      status: 'ACTIVE',
      registrationNumber: 'BD-001',
      deletedAt: null,
    }) as Record<string, unknown>;
    expect('status' in parsed).toBe(false);
    expect('registrationNumber' in parsed).toBe(false);
  });
});

describe('chainSettingsUpdateRequestSchema', () => {
  it('accepts each field alone; contacts and logo are clearable with null', () => {
    expect(chainSettingsUpdateRequestSchema.safeParse({ name: 'Novi naziv' }).success).toBe(true);
    expect(chainSettingsUpdateRequestSchema.safeParse({ contactEmail: 'a@b.test' }).success).toBe(
      true,
    );
    expect(chainSettingsUpdateRequestSchema.safeParse({ contactEmail: null }).success).toBe(true);
    expect(
      chainSettingsUpdateRequestSchema.safeParse({ contactPhone: '+381601234567' }).success,
    ).toBe(true);
    expect(chainSettingsUpdateRequestSchema.safeParse({ contactPhone: null }).success).toBe(true);
    expect(
      chainSettingsUpdateRequestSchema.safeParse({ logoKey: 'chain-logos/c1/x.png' }).success,
    ).toBe(true);
    expect(chainSettingsUpdateRequestSchema.safeParse({ logoKey: null }).success).toBe(true);
  });

  it('rejects an empty object, a blank name and a malformed email', () => {
    expect(chainSettingsUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(chainSettingsUpdateRequestSchema.safeParse({ name: '' }).success).toBe(false);
    expect(chainSettingsUpdateRequestSchema.safeParse({ contactEmail: 'nije-email' }).success).toBe(
      false,
    );
  });

  it('contactPhone must be a real phone: digits/+/spaces only, 6–15 digits', () => {
    // Real-world Serbian formats pass…
    for (const phone of ['+381601234567', '+381 60 123 4567', '011/324-5678', '0601234567']) {
      expect(chainSettingsUpdateRequestSchema.safeParse({ contactPhone: phone }).success).toBe(
        true,
      );
    }
    // …letters, mixed garbage, and too-short/too-long digit counts do NOT.
    for (const phone of ['46456465fd4654sadasda', 'abc', '060 pozovi me', '12345', '+']) {
      expect(chainSettingsUpdateRequestSchema.safeParse({ contactPhone: phone }).success).toBe(
        false,
      );
    }
  });

  it('prices are NOT part of the owner surface — Klopino tim changes them', () => {
    expect(chainSettingsUpdateRequestSchema.safeParse({ bagFee: 1 }).success).toBe(false);
    expect(chainSettingsUpdateRequestSchema.safeParse({ monthlyFeePerVenue: 1 }).success).toBe(
      false,
    );
  });
});

describe('chain field schemas (shared by the API and the admin forms)', () => {
  it('chainPibSchema accepts 8–13 digits only', () => {
    expect(chainPibSchema.safeParse('10845239').success).toBe(true);
    expect(chainPibSchema.safeParse('1084523911111').success).toBe(true);
    expect(chainPibSchema.safeParse('1084523').success).toBe(false);
    expect(chainPibSchema.safeParse('10845239a').success).toBe(false);
  });

  it('chainContactEmailSchema accepts an address up to 160 chars', () => {
    expect(chainContactEmailSchema.safeParse('kontakt@uzorak.test').success).toBe(true);
    expect(chainContactEmailSchema.safeParse('kontakt@').success).toBe(false);
    expect(chainContactEmailSchema.safeParse(`${'a'.repeat(155)}@x.test`).success).toBe(false);
  });
});
