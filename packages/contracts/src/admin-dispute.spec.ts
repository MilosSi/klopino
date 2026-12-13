import {
  adminDisputeDetailSchema,
  adminDisputeResponseSchema,
  disputeOverrideRequestSchema,
  disputeQueueItemSchema,
  disputeQueueQuerySchema,
  disputeQueueResponseSchema,
  disputeResolveRequestSchema,
} from './admin-dispute';

const uuid1 = '018f9a1e-0000-7000-8000-000000000001';
const uuid2 = '018f9a1e-0000-7000-8000-000000000002';
const uuid3 = '018f9a1e-0000-7000-8000-000000000003';

describe('disputeQueueQuerySchema', () => {
  it('defaults to the open filter on page 1 with 12 per page', () => {
    expect(disputeQueueQuerySchema.parse({})).toEqual({
      filter: 'open',
      page: 1,
      pageSize: 12,
    });
  });

  it('coerces page/pageSize from query strings', () => {
    const parsed = disputeQueueQuerySchema.parse({ filter: 'all', page: '2', pageSize: '20' });
    expect(parsed).toEqual({ filter: 'all', page: 2, pageSize: 20 });
  });

  it('caps pageSize at 50 and rejects page 0', () => {
    expect(disputeQueueQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
    expect(disputeQueueQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('rejects an unknown filter', () => {
    expect(disputeQueueQuerySchema.safeParse({ filter: 'resolved' }).success).toBe(false);
  });
});

describe('disputeQueueItemSchema', () => {
  const base = {
    id: uuid1,
    reservationId: uuid2,
    code: 'SP-AB3F',
    venue: { id: uuid3, name: 'Pekara Centar', address: 'Knez Mihailova 5, Beograd' },
    buyerName: 'Ana Anić',
    buyerPhoneMasked: '+3816•••••12',
    reservationDate: '2026-06-01',
    windowStartUtc: new Date('2026-06-01T16:00:00Z'),
    windowEndUtc: new Date('2026-06-01T18:00:00Z'),
    decisionDeadlineUtc: new Date('2026-06-02T19:00:00Z'),
    openedAt: new Date('2026-06-01T10:00:00Z'),
    status: 'OPEN' as const,
  };

  it('parses a valid queue item', () => {
    expect(disputeQueueItemSchema.safeParse(base).success).toBe(true);
  });

  it('accepts a null decision deadline (no-show instant unknown)', () => {
    expect(disputeQueueItemSchema.safeParse({ ...base, decisionDeadlineUtc: null }).success).toBe(
      true,
    );
  });

  it('rejects an unknown dispute status', () => {
    expect(disputeQueueItemSchema.safeParse({ ...base, status: 'UNKNOWN' }).success).toBe(false);
  });

  it('requires the venue block with an address', () => {
    expect(
      disputeQueueItemSchema.safeParse({
        ...base,
        venue: { id: uuid3, name: 'Pekara Centar' },
      }).success,
    ).toBe(false);
  });

  it('carries buyerName + masked phone but never raw phone/buyerId/email', () => {
    const parsed = disputeQueueItemSchema.parse({
      ...base,
      buyerId: 'secret',
      buyerPhone: '+381601234512',
      buyerEmail: 'ana@example.com',
    });
    expect(parsed.buyerName).toBe('Ana Anić');
    expect(parsed.buyerPhoneMasked).toBe('+3816•••••12');
    expect('buyerId' in parsed).toBe(false);
    expect('buyerPhone' in parsed).toBe(false);
    expect('buyerEmail' in parsed).toBe(false);
  });
});

describe('disputeQueueResponseSchema', () => {
  const item = {
    id: uuid1,
    reservationId: uuid2,
    code: 'SP-AB3F',
    venue: { id: uuid3, name: 'Pekara Centar', address: 'Knez Mihailova 5, Beograd' },
    buyerName: 'Ana Anić',
    buyerPhoneMasked: '+3816•••••12',
    reservationDate: '2026-06-01',
    windowStartUtc: new Date('2026-06-01T16:00:00Z'),
    windowEndUtc: new Date('2026-06-01T18:00:00Z'),
    decisionDeadlineUtc: null,
    openedAt: new Date('2026-06-01T10:00:00Z'),
    status: 'OPEN' as const,
  };

  it('parses the paginated envelope with the three pill counts', () => {
    expect(
      disputeQueueResponseSchema.safeParse({
        items: [item],
        total: 1,
        openCount: 1,
        allCount: 3,
        overdueCount: 0,
        page: 1,
        pageSize: 12,
      }).success,
    ).toBe(true);
  });

  it('rejects a bare array (the list is an envelope now)', () => {
    expect(disputeQueueResponseSchema.safeParse([item]).success).toBe(false);
  });

  it('rejects non-integer counts', () => {
    expect(
      disputeQueueResponseSchema.safeParse({
        items: [],
        total: 0.5,
        openCount: 0,
        allCount: 0,
        overdueCount: 0,
        page: 1,
        pageSize: 12,
      }).success,
    ).toBe(false);
  });
});

describe('adminDisputeDetailSchema', () => {
  const base = {
    id: uuid1,
    reservationId: uuid2,
    code: 'SP-AB3F',
    status: 'OPEN' as const,
    openedAt: new Date('2026-06-01T10:00:00Z'),
    resolvedBy: null,
    resolvedByName: null,
    resolvedAt: null,
    override: null,
    notes: null,
    buyerDescription: 'Bio sam tamo u 18:05, lokal je bio zatvoren.',
    reservationCode: '4821',
    reservationDate: '2026-06-01',
    decisionDeadlineUtc: new Date('2026-06-02T19:00:00Z'),
    receiptPhotoUrl: 'https://cdn.example.com/photo.png',
    bagPhotoUrl: null,
    venue: {
      id: uuid3,
      name: 'Pekara Centar',
      address: 'Knez Mihailova 5, Beograd',
      chainName: 'Pekara Primer',
    },
    buyer: {
      name: 'Ana Anić',
      phoneMasked: '+3816•••••12',
      memberSince: new Date('2026-01-10T09:00:00Z'),
      activeStrikes: 1,
      lostDisputes: 0,
    },
    billing: { bagFee: 80, period: '2026-06', waived: false },
    venueHistory: {
      noShowRate30d: 0.2,
      noShowFlagged: false,
      soldTotal30d: 8,
      noShowCount30d: 2,
      disputesOpen: 1,
      disputesProvenFalse: 0,
      terminationThreshold: 2,
      reliabilityScore: null,
    },
    suf: {
      pib: '12345678',
      windowStartUtc: new Date('2026-06-01T16:00:00Z'),
      windowEndUtc: new Date('2026-06-01T18:00:00Z'),
      price: 400,
      fiscalArticleName: null,
    },
  };

  it('parses a valid admin dispute detail', () => {
    expect(adminDisputeDetailSchema.safeParse(base).success).toBe(true);
  });

  it('photo URLs are nullable, not omittable (presignOrNull degrades to null)', () => {
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        receiptPhotoUrl: null,
        bagPhotoUrl: null,
      }).success,
    ).toBe(true);
    const { receiptPhotoUrl: _omitted, ...withoutReceipt } = base;
    void _omitted;
    expect(adminDisputeDetailSchema.safeParse(withoutReceipt).success).toBe(false);
  });

  it('accepts a null decisionDeadlineUtc and null noShowRate30d/reliabilityScore', () => {
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        decisionDeadlineUtc: null,
        venueHistory: { ...base.venueHistory, noShowRate30d: null, reliabilityScore: null },
      }).success,
    ).toBe(true);
  });

  it('carries the buyer block with masked phone but never raw phone/buyerId/email', () => {
    const parsed = adminDisputeDetailSchema.parse({
      ...base,
      buyerId: 'secret',
      buyerPhone: '+381601234512',
      buyer: { ...base.buyer, phone: '+381601234512', email: 'ana@example.com' },
    });
    expect(parsed.buyer.phoneMasked).toBe('+3816•••••12');
    expect('buyerId' in parsed).toBe(false);
    expect('buyerPhone' in parsed).toBe(false);
    expect('phone' in parsed.buyer).toBe(false);
    expect('email' in parsed.buyer).toBe(false);
  });

  it('rejects an invalid dispute status', () => {
    expect(adminDisputeDetailSchema.safeParse({ ...base, status: 'INVALID' }).success).toBe(false);
  });

  it('rejects a non-integer price in suf', () => {
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        suf: { ...base.suf, price: 400.5 },
      }).success,
    ).toBe(false);
  });

  it('rejects a non-integer bagFee (money is integer minor units)', () => {
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        billing: { bagFee: 80.5, period: '2026-06', waived: false },
      }).success,
    ).toBe(false);
  });

  it('billing.waived is a required boolean (trial preview)', () => {
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        billing: { bagFee: 80, period: '2026-06' },
      }).success,
    ).toBe(false);
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        billing: { bagFee: 80, period: '2026-06', waived: 'yes' },
      }).success,
    ).toBe(false);
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        billing: { bagFee: 80, period: '2026-06', waived: true },
      }).success,
    ).toBe(true);
  });

  it('override block is nullable, not omittable', () => {
    const { override: _omitted, ...withoutOverride } = base;
    void _omitted;
    expect(adminDisputeDetailSchema.safeParse(withoutOverride).success).toBe(false);
  });

  it('parses an overridden dispute (date + prior status + reason, no admin id)', () => {
    const overridden = {
      ...base,
      status: 'RESOLVED_BUYER' as const,
      resolvedBy: uuid3,
      resolvedByName: 'Milica Jović',
      resolvedAt: new Date('2026-06-03T09:00:00Z'),
      override: {
        overriddenAt: new Date('2026-06-03T09:00:00Z'),
        statusBeforeOverride: 'RESOLVED_VENUE' as const,
        reason: 'Naknadno dostavljen fiskalni račun.',
      },
    };
    const parsed = adminDisputeDetailSchema.parse({
      ...overridden,
      override: { ...overridden.override, overriddenBy: 'secret-admin-id' },
    });
    expect(parsed.override).toEqual(overridden.override);
    expect(parsed.resolvedByName).toBe('Milica Jović');
    if (!parsed.override) throw new Error('override lost');
    expect('overriddenBy' in parsed.override).toBe(false);
  });

  it('rejects an override block with an unknown statusBeforeOverride', () => {
    expect(
      adminDisputeDetailSchema.safeParse({
        ...base,
        override: {
          overriddenAt: new Date('2026-06-03T09:00:00Z'),
          statusBeforeOverride: 'PENDING',
          reason: 'x'.repeat(10),
        },
      }).success,
    ).toBe(false);
  });

  it('resolvedByName is nullable, not omittable (legacy/auto resolutions)', () => {
    const { resolvedByName: _omitted, ...withoutName } = base;
    void _omitted;
    expect(adminDisputeDetailSchema.safeParse(withoutName).success).toBe(false);
  });
});

describe('disputeOverrideRequestSchema', () => {
  it('parses a valid override to either direction', () => {
    expect(
      disputeOverrideRequestSchema.safeParse({
        to: 'BUYER',
        reason: 'Naknadno dostavljen dokaz.',
      }).success,
    ).toBe(true);
    expect(
      disputeOverrideRequestSchema.safeParse({
        to: 'VENUE',
        reason: 'Račun se pokazao falsifikovanim.',
      }).success,
    ).toBe(true);
  });

  it('reason is mandatory', () => {
    expect(disputeOverrideRequestSchema.safeParse({ to: 'BUYER' }).success).toBe(false);
  });

  it('rejects a reason under 5 chars and over 2000 chars', () => {
    expect(disputeOverrideRequestSchema.safeParse({ to: 'BUYER', reason: 'abcd' }).success).toBe(
      false,
    );
    expect(
      disputeOverrideRequestSchema.safeParse({ to: 'BUYER', reason: 'a'.repeat(2001) }).success,
    ).toBe(false);
  });

  it('rejects an unknown direction', () => {
    expect(
      disputeOverrideRequestSchema.safeParse({ to: 'ADMIN', reason: 'valid reason' }).success,
    ).toBe(false);
  });
});

describe('disputeResolveRequestSchema', () => {
  it('accepts an empty object (no notes)', () => {
    expect(disputeResolveRequestSchema.safeParse({}).success).toBe(true);
  });

  it('accepts notes within limit', () => {
    expect(disputeResolveRequestSchema.safeParse({ notes: 'Buyer confirmed.' }).success).toBe(true);
  });

  it('rejects notes exceeding 2000 chars', () => {
    expect(disputeResolveRequestSchema.safeParse({ notes: 'a'.repeat(2001) }).success).toBe(false);
  });
});

describe('adminDisputeResponseSchema', () => {
  const base = {
    id: uuid1,
    status: 'RESOLVED_BUYER' as const,
    resolvedBy: 'admin@platform.test',
    resolvedAt: new Date('2026-06-02T12:00:00Z'),
    reservationStatus: 'COLLECTED' as const,
  };

  it('parses a valid admin dispute response', () => {
    const parsed = adminDisputeResponseSchema.parse(base);
    expect(parsed.status).toBe('RESOLVED_BUYER');
    expect(parsed.reservationStatus).toBe('COLLECTED');
  });

  it('strips unknown internal fields (e.g. notes, receiptPhotoKey)', () => {
    const parsed = adminDisputeResponseSchema.parse({
      ...base,
      notes: 'internal notes',
      receiptPhotoKey: 'disputes/secret.png',
    }) as Record<string, unknown>;
    expect('notes' in parsed).toBe(false);
    expect('receiptPhotoKey' in parsed).toBe(false);
  });

  it('rejects an invalid reservation status', () => {
    expect(
      adminDisputeResponseSchema.safeParse({ ...base, reservationStatus: 'BAD_STATUS' }).success,
    ).toBe(false);
  });
});
