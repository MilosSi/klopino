import {
  adminInvoiceItemSchema,
  adminInvoiceListQuerySchema,
  adminInvoiceListResponseSchema,
  adminInvoiceProjectionQuerySchema,
  adminInvoiceProjectionSchema,
  adminInvoiceStatementSchema,
  invoiceResponseSchema,
  statementResponseSchema,
} from './invoice';

const validInvoice = {
  id: '018f9a1e-0000-7000-8000-000000000001',
  chainId: '018f9a1e-0000-7000-8000-000000000002',
  period: '2026-06',
  total: 12000,
  status: 'ISSUED' as const,
  number: 'SO-1/2026',
  issuedAt: new Date('2026-07-01T00:00:00Z'),
  paidAt: null,
};

describe('invoiceResponseSchema', () => {
  it('includes paidAt in the parsed shape (null when unpaid)', () => {
    const parsed = invoiceResponseSchema.parse(validInvoice);
    expect('paidAt' in parsed).toBe(true);
    expect(parsed.paidAt).toBeNull();
  });

  it('carries the document number — nullable while DRAFT, required in the shape', () => {
    expect(invoiceResponseSchema.parse(validInvoice).number).toBe('SO-1/2026');
    expect(invoiceResponseSchema.safeParse({ ...validInvoice, number: null }).success).toBe(true);
    const { number, ...withoutNumber } = validInvoice;
    void number;
    expect(invoiceResponseSchema.safeParse(withoutNumber).success).toBe(false);
  });

  it('parses paidAt as a Date when present', () => {
    const parsed = invoiceResponseSchema.parse({
      ...validInvoice,
      paidAt: new Date('2026-07-15T12:00:00Z'),
    });
    expect(parsed.paidAt).toBeInstanceOf(Date);
  });

  it('rejects a non-integer total', () => {
    expect(invoiceResponseSchema.safeParse({ ...validInvoice, total: 120.5 }).success).toBe(false);
  });
});

describe('statementResponseSchema — items + the upcoming monthly fee', () => {
  it('carries booked items and a nullable projected monthly fee', () => {
    const parsed = statementResponseSchema.parse({
      items: [
        {
          id: '018f9a1e-0000-7000-8000-000000000010',
          venueId: '018f9a1e-0000-7000-8000-000000000011',
          reservationId: null,
          type: 'MONTHLY_FEE',
          amount: 1000,
          period: '2026-06',
        },
      ],
      projectedMonthlyFee: 1000,
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.projectedMonthlyFee).toBe(1000);
    expect(
      statementResponseSchema.safeParse({ items: [], projectedMonthlyFee: null }).success,
    ).toBe(true);
    expect(statementResponseSchema.safeParse({ items: [] }).success).toBe(false);
  });
});

// ── Admin Fakture ───────────────────────────────────────────────

describe('adminInvoiceListQuerySchema', () => {
  it('defaults page/pageSize and keeps all filters optional', () => {
    const parsed = adminInvoiceListQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(12);
    expect(parsed.period).toBeUndefined();
    expect(parsed.status).toBeUndefined();
    expect(parsed.chainId).toBeUndefined();
  });

  it('accepts a valid period and rejects malformed ones', () => {
    expect(adminInvoiceListQuerySchema.safeParse({ period: '2026-07' }).success).toBe(true);
    expect(adminInvoiceListQuerySchema.safeParse({ period: '2026-13' }).success).toBe(false);
    expect(adminInvoiceListQuerySchema.safeParse({ period: '2026-7' }).success).toBe(false);
    expect(adminInvoiceListQuerySchema.safeParse({ period: 'jul-2026' }).success).toBe(false);
  });

  it('accepts only real invoice statuses (OVERDUE stays unwired)', () => {
    expect(adminInvoiceListQuerySchema.safeParse({ status: 'DRAFT' }).success).toBe(true);
    expect(adminInvoiceListQuerySchema.safeParse({ status: 'OVERDUE' }).success).toBe(false);
    expect(adminInvoiceListQuerySchema.safeParse({ status: 'nope' }).success).toBe(false);
  });

  it('coerces page params from strings and caps pageSize at 50', () => {
    const parsed = adminInvoiceListQuerySchema.parse({ page: '2', pageSize: '50' });
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(50);
    expect(adminInvoiceListQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
  });

  it('rejects a non-uuid chainId', () => {
    expect(adminInvoiceListQuerySchema.safeParse({ chainId: '10' }).success).toBe(false);
  });
});

const validAdminItem = {
  ...validInvoice,
  chainName: 'Pekara Ogled',
  venueCount: 3,
  bagCount: 42,
  feeSum: 3360,
  baseSum: 3000,
  correctionSum: -160,
  dueAt: new Date('2026-07-16T00:00:00Z'),
  openDisputeCount: 0,
};

describe('adminInvoiceItemSchema', () => {
  it('parses the enriched row (dueAt nullable for DRAFT)', () => {
    const parsed = adminInvoiceItemSchema.parse(validAdminItem);
    expect(parsed.chainName).toBe('Pekara Ogled');
    expect(parsed.correctionSum).toBe(-160);
    expect(adminInvoiceItemSchema.safeParse({ ...validAdminItem, dueAt: null }).success).toBe(true);
  });

  it('rejects non-integer money sums', () => {
    expect(adminInvoiceItemSchema.safeParse({ ...validAdminItem, feeSum: 33.6 }).success).toBe(
      false,
    );
  });

  it('openDisputeCount is a mandatory non-negative int (the issue-time reminder)', () => {
    expect(adminInvoiceItemSchema.parse(validAdminItem).openDisputeCount).toBe(0);
    expect(
      adminInvoiceItemSchema.safeParse({ ...validAdminItem, openDisputeCount: 2 }).success,
    ).toBe(true);
    expect(
      adminInvoiceItemSchema.safeParse({ ...validAdminItem, openDisputeCount: -1 }).success,
    ).toBe(false);
    const { openDisputeCount, ...without } = validAdminItem;
    void openDisputeCount;
    expect(adminInvoiceItemSchema.safeParse(without).success).toBe(false);
  });
});

describe('adminInvoiceListResponseSchema', () => {
  it('carries items + pagination + the filtered sums row + status pills', () => {
    const parsed = adminInvoiceListResponseSchema.parse({
      items: [validAdminItem],
      total: 1,
      page: 1,
      pageSize: 12,
      sums: { bagCount: 42, feeSum: 3360, baseSum: 3000, correctionSum: -160, totalSum: 6200 },
      statusCounts: { DRAFT: 0, ISSUED: 1, PAID: 0 },
    });
    expect(parsed.sums.totalSum).toBe(6200);
    expect(parsed.statusCounts.ISSUED).toBe(1);
  });

  it('requires the statusCounts keys', () => {
    expect(
      adminInvoiceListResponseSchema.safeParse({
        items: [],
        total: 0,
        page: 1,
        pageSize: 12,
        sums: { bagCount: 0, feeSum: 0, baseSum: 0, correctionSum: 0, totalSum: 0 },
        statusCounts: { DRAFT: 0, ISSUED: 0 },
      }).success,
    ).toBe(false);
  });
});

describe('adminInvoiceStatementSchema', () => {
  const statement = {
    invoice: validAdminItem,
    chain: {
      id: validInvoice.chainId,
      name: 'Pekara Ogled',
      pib: '123456789',
      registrationNumber: '20112233',
      venueCount: 3,
    },
    lines: [
      {
        kind: 'BAGS' as const,
        venueId: '018f9a1e-0000-7000-8000-000000000011',
        venueName: 'Ogled Centar',
        count: 42,
        unitFee: 80,
        amount: 3360,
        feeModel: 'FIXED' as const,
        percentBp: null,
      },
      { kind: 'MONTHLY' as const, venueCount: 3, unitFee: 1000, amount: 3000 },
      {
        kind: 'CORRECTION' as const,
        amount: -80,
        reservationCode: '7C21',
        disputeCode: 'SP-AB3F',
        label: 'DISPUTE' as const,
      },
    ],
    control: {
      stored: 6200,
      recomputed: 6200,
      matches: true,
      computedAt: new Date('2026-07-28T10:00:00Z'),
    },
  };

  it('parses the grouped statement with all three line kinds', () => {
    const parsed = adminInvoiceStatementSchema.parse(statement);
    expect(parsed.lines).toHaveLength(3);
    expect(parsed.control.matches).toBe(true);
  });

  it('allows a null unitFee (non-integral average) and null dispute refs', () => {
    const ok = adminInvoiceStatementSchema.safeParse({
      ...statement,
      lines: [
        { ...statement.lines[0], unitFee: null },
        {
          kind: 'CORRECTION',
          amount: -80,
          reservationCode: null,
          disputeCode: null,
          label: 'OTHER',
        },
      ],
    });
    expect(ok.success).toBe(true);
  });

  it('a PERCENT BAGS line carries the bp (unitFee is typically null)', () => {
    expect(
      adminInvoiceStatementSchema.safeParse({
        ...statement,
        lines: [{ ...statement.lines[0], unitFee: null, feeModel: 'PERCENT', percentBp: 1500 }],
      }).success,
    ).toBe(true);
    // feeModel is mandatory on the BAGS line — the PDF branches on it.
    const withoutModel: Record<string, unknown> = { ...statement.lines[0] };
    delete withoutModel['feeModel'];
    expect(
      adminInvoiceStatementSchema.safeParse({ ...statement, lines: [withoutModel] }).success,
    ).toBe(false);
  });

  it('rejects an unknown line kind', () => {
    expect(
      adminInvoiceStatementSchema.safeParse({
        ...statement,
        lines: [{ kind: 'MYSTERY', amount: 1 }],
      }).success,
    ).toBe(false);
  });
});

// ── Admin current-period projection ────────────────────────────

describe('adminInvoiceProjectionQuerySchema', () => {
  it('requires a well-formed period', () => {
    expect(adminInvoiceProjectionQuerySchema.safeParse({ period: '2026-07' }).success).toBe(true);
    expect(adminInvoiceProjectionQuerySchema.safeParse({ period: '2026-13' }).success).toBe(false);
    expect(adminInvoiceProjectionQuerySchema.safeParse({ period: 'jul-2026' }).success).toBe(false);
    expect(adminInvoiceProjectionQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('adminInvoiceProjectionSchema', () => {
  const validProjection = {
    period: '2026-07',
    items: [
      {
        chainId: '018f9a1e-0000-7000-8000-000000000002',
        chainName: 'Pekara Ogled',
        venueCount: 3,
        bagCount: 42,
        feeSum: 3360,
        projectedBaseSum: 3000,
        correctionSum: -160,
        projectedTotal: 6200,
      },
    ],
    sums: {
      bagCount: 42,
      feeSum: 3360,
      projectedBaseSum: 3000,
      correctionSum: -160,
      projectedTotal: 6200,
    },
    computedAt: new Date('2026-07-31T10:00:00Z'),
  };

  it('parses the per-chain projection with the sums row and computedAt', () => {
    const parsed = adminInvoiceProjectionSchema.parse(validProjection);
    expect(parsed.items[0]?.projectedTotal).toBe(6200);
    expect(parsed.sums.projectedBaseSum).toBe(3000);
    expect(parsed.computedAt).toBeInstanceOf(Date);
  });

  it('accepts an empty projection (no billable venues, nothing booked)', () => {
    const parsed = adminInvoiceProjectionSchema.parse({
      ...validProjection,
      items: [],
      sums: { bagCount: 0, feeSum: 0, projectedBaseSum: 0, correctionSum: 0, projectedTotal: 0 },
    });
    expect(parsed.items).toHaveLength(0);
  });

  it('rejects non-integer money sums and a non-uuid chainId', () => {
    expect(
      adminInvoiceProjectionSchema.safeParse({
        ...validProjection,
        items: [{ ...validProjection.items[0], projectedBaseSum: 30.5 }],
      }).success,
    ).toBe(false);
    expect(
      adminInvoiceProjectionSchema.safeParse({
        ...validProjection,
        items: [{ ...validProjection.items[0], chainId: '10' }],
      }).success,
    ).toBe(false);
  });
});
