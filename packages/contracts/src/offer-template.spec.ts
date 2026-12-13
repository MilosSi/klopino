import {
  offerTemplateCreateRequestSchema,
  offerTemplateResponseSchema,
  offerTemplateUpdateRequestSchema,
} from './offer-template';

describe('offer-template window ordering', () => {
  const valid = {
    daysOfWeek: [6, 7],
    lines: [{ category: 'STANDARD' as const, bagCount: 4, price: 400 }],
    windowStartLocal: '18:00',
    windowEndLocal: '19:00',
  };

  it('create accepts start < end', () => {
    expect(offerTemplateCreateRequestSchema.safeParse(valid).success).toBe(true);
  });

  it('create rejects end ≤ start (no cross-midnight windows in MVP)', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, windowEndLocal: '18:00' }).success,
    ).toBe(false);
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, windowEndLocal: '17:30' }).success,
    ).toBe(false);
  });

  it('update rejects an inverted pair, but allows a lone window field', () => {
    expect(
      offerTemplateUpdateRequestSchema.safeParse({
        windowStartLocal: '19:00',
        windowEndLocal: '18:00',
      }).success,
    ).toBe(false);
    // A single-field PATCH cannot be ordered client-side alone — the pair rule
    // applies only when both fields travel together.
    expect(offerTemplateUpdateRequestSchema.safeParse({ windowStartLocal: '19:00' }).success).toBe(
      true,
    );
  });
});

describe('offerTemplateResponseSchema — whitelist', () => {
  const row = {
    id: '018f9a1e-0000-7000-8000-000000000000',
    chainId: '018f9a1e-0000-7000-8000-000000000001',
    venueId: null,
    daysOfWeek: [1, 2, 3],
    windowStartLocal: '18:00',
    windowEndLocal: '20:00',
    publishTimeLocal: '10:00',
    active: true,
    publishMode: 'AUTO' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
    // Always attached by the service, ladder-ordered.
    lines: [{ category: 'STANDARD' as const, bagCount: 5, price: 400 }],
  };

  it('accepts the whitelisted offer-template shape', () => {
    expect(offerTemplateResponseSchema.safeParse(row).success).toBe(true);
  });

  it('carries publishMode', () => {
    const parsed = offerTemplateResponseSchema.parse(row);
    expect(parsed.publishMode).toBe('AUTO');
  });

  it('strips the internal deletedAt column (whitelist by .pick)', () => {
    const parsed = offerTemplateResponseSchema.parse({
      ...row,
      deletedAt: new Date(),
    });
    expect('deletedAt' in parsed).toBe(false);
  });

  it('carries publishTimeLocal as a string', () => {
    const parsed = offerTemplateResponseSchema.parse(row);
    expect(parsed.publishTimeLocal).toBe('10:00');
  });
});

describe('offer-template publishTimeLocal', () => {
  const valid = {
    daysOfWeek: [6, 7],
    lines: [{ category: 'STANDARD' as const, bagCount: 4, price: 400 }],
    windowStartLocal: '19:30',
    windowEndLocal: '20:30',
  };

  it('create accepts publishTimeLocal on the hour', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '14:00' }).success,
    ).toBe(true);
  });

  it('create rejects non-hour-granularity publishTimeLocal', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '14:30' }).success,
    ).toBe(false);
  });

  it('create rejects an out-of-range hour', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '25:00' }).success,
    ).toBe(false);
  });

  it('create rejects a non-zero-padded hour', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '9:00' }).success,
    ).toBe(false);
  });

  it('create passes without publishTimeLocal (optional — DB default applies)', () => {
    expect(offerTemplateCreateRequestSchema.safeParse(valid).success).toBe(true);
  });

  it('create rejects publishTimeLocal >= windowStartLocal', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '20:00' }).success,
    ).toBe(false);
    // equality — publish must be strictly before the window start
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '19:30' }).success,
    ).toBe(false);
  });

  it('create accepts publishTimeLocal strictly before windowStartLocal', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishTimeLocal: '19:00' }).success,
    ).toBe(true);
  });

  it('update accepts a lone publishTimeLocal field', () => {
    expect(offerTemplateUpdateRequestSchema.safeParse({ publishTimeLocal: '14:00' }).success).toBe(
      true,
    );
  });

  it('update rejects publishTimeLocal >= windowStartLocal when both present', () => {
    expect(
      offerTemplateUpdateRequestSchema.safeParse({
        publishTimeLocal: '20:00',
        windowStartLocal: '19:30',
        windowEndLocal: '20:30',
      }).success,
    ).toBe(false);
  });
});

describe('offer-template lines (category ladder)', () => {
  const base = {
    daysOfWeek: [6, 7],
    windowStartLocal: '18:00',
    windowEndLocal: '19:00',
  };
  const line = { category: 'STANDARD' as const, bagCount: 3, price: 400 };

  it('create accepts 1–3 unique-category lines', () => {
    expect(offerTemplateCreateRequestSchema.safeParse({ ...base, lines: [line] }).success).toBe(
      true,
    );
    expect(offerTemplateCreateRequestSchema.safeParse({ ...base, lines: [] }).success).toBe(false);
    // dup category
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...base, lines: [line, line] }).success,
    ).toBe(false);
    // >3 and dup
    expect(
      offerTemplateCreateRequestSchema.safeParse({
        ...base,
        lines: [
          line,
          { ...line, category: 'PREMIUM' as const, price: 600 },
          { ...line, category: 'GURMAN' as const, price: 800 },
          line,
        ],
      }).success,
    ).toBe(false);
  });

  it('create without lines FAILS — lines are mandatory (categories are the only path)', () => {
    expect(offerTemplateCreateRequestSchema.safeParse(base).success).toBe(false);
  });

  it('create ignores the removed legacy head trio (unknown keys are stripped)', () => {
    const parsed = offerTemplateCreateRequestSchema.safeParse({
      ...base,
      lines: [line],
      bagCount: 4,
      price: 400,
      categoryLabel: 'Pekarska kesa',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty('bagCount');
      expect(parsed.data).not.toHaveProperty('price');
      expect(parsed.data).not.toHaveProperty('categoryLabel');
    }
  });

  it('update: lines optional (partial PATCH) but when present follow create rules', () => {
    expect(offerTemplateUpdateRequestSchema.safeParse({}).success).toBe(true);
    expect(offerTemplateUpdateRequestSchema.safeParse({ lines: [] }).success).toBe(false);
    expect(offerTemplateUpdateRequestSchema.safeParse({ lines: [line, line] }).success).toBe(false);
    expect(offerTemplateUpdateRequestSchema.safeParse({ lines: [line] }).success).toBe(true);
  });

  it('response carries lines', () => {
    const row = {
      id: '018f9a1e-0000-7000-8000-000000000000',
      chainId: '018f9a1e-0000-7000-8000-000000000001',
      venueId: null,
      daysOfWeek: [1, 2, 3],
      windowStartLocal: '18:00',
      windowEndLocal: '20:00',
      publishTimeLocal: '10:00',
      active: true,
      publishMode: 'AUTO' as const,
      createdAt: new Date(),
      updatedAt: new Date(),
      lines: [line],
    };
    const parsed = offerTemplateResponseSchema.parse(row);
    expect(parsed.lines).toEqual([line]);
    // Missing lines fail — the API always attaches them (possibly []).
    const { lines: _lines, ...withoutLines } = row;
    expect(offerTemplateResponseSchema.safeParse(withoutLines).success).toBe(false);
  });
});

describe('offer-template publishMode (AUTO auto-publishes; MANUAL waits for the tap)', () => {
  const valid = {
    daysOfWeek: [6, 7],
    lines: [{ category: 'STANDARD' as const, bagCount: 4, price: 400 }],
    windowStartLocal: '19:30',
    windowEndLocal: '20:30',
  };

  it('MANUAL create allows an empty daysOfWeek (no schedule)', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({
        ...valid,
        publishMode: 'MANUAL',
        daysOfWeek: [],
      }).success,
    ).toBe(true);
  });

  it('AUTO create with an empty daysOfWeek FAILS (autoNeedsDays)', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({
        ...valid,
        publishMode: 'AUTO',
        daysOfWeek: [],
      }).success,
    ).toBe(false);
    // Default (no publishMode) is AUTO → the empty schedule is rejected too.
    expect(offerTemplateCreateRequestSchema.safeParse({ ...valid, daysOfWeek: [] }).success).toBe(
      false,
    );
  });

  it('AUTO create with ≥1 weekday passes', () => {
    expect(
      offerTemplateCreateRequestSchema.safeParse({ ...valid, publishMode: 'AUTO' }).success,
    ).toBe(true);
  });

  it('update toggling only { active:false } still validates (carries no publishMode/daysOfWeek)', () => {
    expect(offerTemplateUpdateRequestSchema.safeParse({ active: false }).success).toBe(true);
  });

  it('update to AUTO with an empty daysOfWeek FAILS; to MANUAL passes', () => {
    expect(
      offerTemplateUpdateRequestSchema.safeParse({ publishMode: 'AUTO', daysOfWeek: [] }).success,
    ).toBe(false);
    expect(
      offerTemplateUpdateRequestSchema.safeParse({ publishMode: 'MANUAL', daysOfWeek: [] }).success,
    ).toBe(true);
  });
});
