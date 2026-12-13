import { VENUE_TYPES } from './index';
import {
  venueCreateRequestSchema,
  venuePublicSchema,
  venueResponseSchema,
  venueStaffListItemSchema,
} from './venue';

const validCreate = {
  name: 'Pekara Centar',
  type: 'BAKERY' as const,
  address: 'Knez Mihailova 1, Beograd',
  lat: 44.8167,
  lng: 20.4574,
};

describe('venueCreateRequestSchema', () => {
  it('accepts a valid venue', () => {
    expect(venueCreateRequestSchema.parse(validCreate)).toMatchObject(validCreate);
  });

  it('rejects an unknown venue type (enum from the schema)', () => {
    expect(venueCreateRequestSchema.safeParse({ ...validCreate, type: 'CAFE' }).success).toBe(
      false,
    );
  });

  it('strips a stray pib (old client) — PIB is chain-level now', () => {
    const parsed = venueCreateRequestSchema.parse({ ...validCreate, pib: '12345678' });
    expect('pib' in parsed).toBe(false);
  });

  it('rejects out-of-range latitude', () => {
    expect(venueCreateRequestSchema.safeParse({ ...validCreate, lat: 200 }).success).toBe(false);
  });

  it('strips server-managed fields (whitelist)', () => {
    const parsed = venueCreateRequestSchema.parse({
      ...validCreate,
      id: 'should-be-ignored',
      status: 'ACTIVE',
      collectedBagsTotal: 999,
    });
    expect('id' in parsed).toBe(false);
    expect('status' in parsed).toBe(false);
    expect('collectedBagsTotal' in parsed).toBe(false);
  });
});

describe('venueResponseSchema', () => {
  it('never carries soft-delete or bookkeeping timestamps', () => {
    const keys = Object.keys(venueResponseSchema.shape);
    expect(keys).not.toContain('deletedAt');
    expect(keys).not.toContain('updatedAt');
  });

  it('parses a full venue row', () => {
    const row = {
      id: '0192f0c0-0000-7000-8000-000000000000',
      chainId: '0192f0c0-0000-7000-8000-0000000000aa',
      name: 'Pekara Centar',
      type: 'BAKERY' as const,
      address: 'Knez Mihailova 1',
      bagDescription: null,
      lat: 44.8167,
      lng: 20.4574,
      pib: '12345678',
      fiscalArticleName: 'Klopino kesa',
      status: 'ONBOARDING' as const,
      usesChainDefault: true,
      publishingPaused: false,
      deactivated: false,
      collectedBagsTotal: 0,
      trialEndsAt: null,
      trialStartedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
    expect(venueResponseSchema.parse(row)).toMatchObject({ id: row.id, status: 'ONBOARDING' });
  });

  it('pib is nullable — legacy rows / a chain-level PIB now', () => {
    const row = {
      id: '0192f0c0-0000-7000-8000-000000000000',
      chainId: '0192f0c0-0000-7000-8000-0000000000aa',
      name: 'Pekara Centar',
      type: 'BAKERY' as const,
      address: 'Knez Mihailova 1',
      bagDescription: null,
      lat: 44.8167,
      lng: 20.4574,
      pib: null,
      fiscalArticleName: 'Klopino kesa',
      status: 'ONBOARDING' as const,
      usesChainDefault: true,
      publishingPaused: false,
      deactivated: false,
      collectedBagsTotal: 0,
      trialEndsAt: null,
      trialStartedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
    expect(venueResponseSchema.parse(row).pib).toBeNull();
  });
});

describe('venuePublicSchema (browse-safe, no PII)', () => {
  const fullRow = {
    id: '0192f0c0-0000-7000-8000-000000000000',
    chainId: '0192f0c0-0000-7000-8000-0000000000aa',
    name: 'Pekara Centar',
    type: 'BAKERY' as const,
    address: 'Knez Mihailova 1',
    lat: 44.8167,
    lng: 20.4574,
    pib: '12345678',
    fiscalArticleName: 'Klopino kesa',
    status: 'ACTIVE' as const,
    usesChainDefault: true,
    collectedBagsTotal: 42,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  it('keeps the browse-safe fields buyers need', () => {
    const parsed = venuePublicSchema.parse(fullRow);
    expect(parsed).toMatchObject({
      id: fullRow.id,
      name: 'Pekara Centar',
      type: 'BAKERY',
      address: 'Knez Mihailova 1',
      lat: 44.8167,
      lng: 20.4574,
      status: 'ACTIVE',
    });
  });

  it('strips PII and business metrics (pib, fiscal name, sales volume)', () => {
    const parsed = venuePublicSchema.parse(fullRow) as Record<string, unknown>;
    expect('pib' in parsed).toBe(false);
    expect('fiscalArticleName' in parsed).toBe(false);
    expect('collectedBagsTotal' in parsed).toBe(false);
    expect('chainId' in parsed).toBe(false);
  });
});

describe('venueStaffListItemSchema (the staff venue-shell feed)', () => {
  const item = {
    id: '0192f0c0-0000-7000-8000-000000000000',
    name: 'Pekara Centar',
    type: 'BAKERY' as const,
    address: 'Knez Mihailova 1',
    lat: 44.8167,
    lng: 20.4574,
    status: 'ACTIVE' as const,
    trialEndsAt: null,
  };

  it('is the browse-safe shape + a mandatory nullable trialEndsAt', () => {
    expect(venueStaffListItemSchema.safeParse(item).success).toBe(true);
    expect(
      venueStaffListItemSchema.safeParse({
        ...item,
        trialEndsAt: new Date('2026-12-01T00:00:00Z'),
      }).success,
    ).toBe(true);
    const { trialEndsAt: _omit, ...withoutTrial } = item;
    void _omit;
    expect(venueStaffListItemSchema.safeParse(withoutTrial).success).toBe(false);
  });

  it('still strips PII exactly like venuePublicSchema (pib never crosses)', () => {
    const parsed = venueStaffListItemSchema.parse({
      ...item,
      pib: '12345678',
      fiscalArticleName: 'X',
      collectedBagsTotal: 3,
    }) as Record<string, unknown>;
    expect('pib' in parsed).toBe(false);
    expect('fiscalArticleName' in parsed).toBe(false);
    expect('collectedBagsTotal' in parsed).toBe(false);
  });
});

describe('enum re-exports', () => {
  it('re-exports the domain venue types', () => {
    expect(VENUE_TYPES).toContain('BAKERY');
  });
});
