import type { BagCategoryLimitResponse, OfferTemplateResponse } from '@so/contracts';
import { describe, expect, it } from 'vitest';
import {
  draftFrom,
  formatDaysShort,
  offerSource,
  splitTemplates,
  validateTemplateDraft,
  type TemplateDraft,
} from './ponuda-logic';

function tplRow(overrides: Partial<OfferTemplateResponse>): OfferTemplateResponse {
  return {
    id: '0192f0c0-0000-7000-8000-000000000001',
    chainId: null,
    venueId: null,
    daysOfWeek: [1, 2, 3, 4, 5],
    windowStartLocal: '19:30',
    windowEndLocal: '20:30',
    publishTimeLocal: '10:00',
    active: true,
    publishMode: 'AUTO',
    createdAt: new Date(),
    updatedAt: new Date(),
    // Attached by the API on every template row.
    lines: [{ category: 'STANDARD', bagCount: 3, price: 400 }],
    ...overrides,
  };
}

/** The seeded platform ranges — what GET /bag-categories returns. */
const LIMITS: BagCategoryLimitResponse[] = [
  { category: 'STANDARD', minPrice: 200, maxPrice: 500 },
  { category: 'PREMIUM', minPrice: 501, maxPrice: 700 },
  { category: 'GURMAN', minPrice: 701, maxPrice: 1000 },
];

describe('offerSource — mirrors domain resolveEffectiveTemplate', () => {
  it('uses the chain default while the switch is on, regardless of an override', () => {
    expect(offerSource(true, false)).toBe('CHAIN');
    expect(offerSource(true, true)).toBe('CHAIN');
  });

  it('uses the own override when opted out AND an override exists', () => {
    expect(offerSource(false, true)).toBe('OWN');
  });

  it('flags the defensive fallback: opted out but no override → still the chain', () => {
    expect(offerSource(false, false)).toBe('CHAIN_FALLBACK');
  });
});

describe('splitTemplates', () => {
  it('separates the chain default from the venue override', () => {
    const chain = tplRow({ chainId: 'c1' });
    const own = tplRow({ id: '0192f0c0-0000-7000-8000-000000000002', venueId: 'v1' });
    expect(splitTemplates([chain, own])).toEqual({ chainDefault: chain, override: own });
    expect(splitTemplates([chain])).toEqual({ chainDefault: chain, override: null });
    expect(splitTemplates([])).toEqual({ chainDefault: null, override: null });
  });
});

describe('formatDaysShort', () => {
  it('renders ISO weekdays as locale short names, Monday-first order', () => {
    expect(formatDaysShort([6, 7], 'sr-Latn-RS')).toBe('sub, ned');
    expect(formatDaysShort([1, 5], 'en-GB')).toBe('Mon, Fri');
  });

  it('sorts out-of-order input', () => {
    expect(formatDaysShort([5, 1], 'en-GB')).toBe('Mon, Fri');
  });
});

describe('draftFrom — per-category slots', () => {
  it('brand-new template: STANDARD enabled 3/400, PREMIUM and GURMAN disabled', () => {
    const draft = draftFrom(null);
    expect(draft.lines.STANDARD).toEqual({ enabled: true, bagCount: '3', price: '400' });
    expect(draft.lines.PREMIUM).toEqual({ enabled: false, bagCount: '', price: '' });
    expect(draft.lines.GURMAN).toEqual({ enabled: false, bagCount: '', price: '' });
  });

  it('fills slots from template.lines; absent categories stay disabled', () => {
    const template = tplRow({
      lines: [
        { category: 'STANDARD', bagCount: 4, price: 450 },
        { category: 'GURMAN', bagCount: 1, price: 800 },
      ],
    });
    const draft = draftFrom(template);
    expect(draft.lines.STANDARD).toEqual({ enabled: true, bagCount: '4', price: '450' });
    expect(draft.lines.PREMIUM).toEqual({ enabled: false, bagCount: '', price: '' });
    expect(draft.lines.GURMAN).toEqual({ enabled: true, bagCount: '1', price: '800' });
  });

  it('defaults publishTimeLocal to 10:00 for a fresh draft (no template)', () => {
    expect(draftFrom(null).publishTimeLocal).toBe('10:00');
  });

  it('copies publishTimeLocal from an existing template', () => {
    const template = tplRow({ publishTimeLocal: '08:00' });
    expect(draftFrom(template).publishTimeLocal).toBe('08:00');
  });

  it('defaults publishMode to AUTO for a fresh draft (no template)', () => {
    expect(draftFrom(null).publishMode).toBe('AUTO');
  });

  it('maps publishMode from an existing MANUAL template', () => {
    expect(draftFrom(tplRow({ publishMode: 'MANUAL' })).publishMode).toBe('MANUAL');
  });
});

describe('validateTemplateDraft — lines-only request', () => {
  const valid: TemplateDraft = {
    daysOfWeek: [6, 7],
    lines: {
      STANDARD: { enabled: true, bagCount: '3', price: '400' },
      PREMIUM: { enabled: false, bagCount: '', price: '' },
      GURMAN: { enabled: true, bagCount: '1', price: '800' },
    },
    windowStartLocal: '18:00',
    windowEndLocal: '19:00',
    publishTimeLocal: '10:00',
    publishMode: 'AUTO',
  };

  it('accepts a valid draft: request.lines ladder-ordered ints, NO legacy fields', () => {
    const result = validateTemplateDraft(valid, LIMITS);
    expect(result.errors).toEqual({});
    expect(result.request).toEqual({
      daysOfWeek: [6, 7],
      lines: [
        { category: 'STANDARD', bagCount: 3, price: 400 },
        { category: 'GURMAN', bagCount: 1, price: 800 },
      ],
      windowStartLocal: '18:00',
      windowEndLocal: '19:00',
      publishTimeLocal: '10:00',
      publishMode: 'AUTO',
    });
    expect(result.request).not.toHaveProperty('bagCount');
    expect(result.request).not.toHaveProperty('price');
    expect(result.request).not.toHaveProperty('categoryLabel');
  });

  it('excludes disabled slots from the request even when they hold stale text', () => {
    const result = validateTemplateDraft(
      {
        ...valid,
        lines: {
          ...valid.lines,
          PREMIUM: { enabled: false, bagCount: 'garbage', price: '-1' },
        },
      },
      LIMITS,
    );
    expect(result.errors).toEqual({});
    expect(result.request?.lines?.map((l) => l.category)).toEqual(['STANDARD', 'GURMAN']);
  });

  it('zero enabled slots → ponuda.err.lines', () => {
    const none = {
      STANDARD: { enabled: false, bagCount: '', price: '' },
      PREMIUM: { enabled: false, bagCount: '', price: '' },
      GURMAN: { enabled: false, bagCount: '', price: '' },
    };
    const result = validateTemplateDraft({ ...valid, lines: none }, LIMITS);
    expect(result.request).toBeNull();
    expect(result.errors.linesEmpty).toBe('ponuda.err.lines');
  });

  it('an enabled GURMAN at 400 → per-slot priceRange error (below 701–1000)', () => {
    const result = validateTemplateDraft(
      {
        ...valid,
        lines: { ...valid.lines, GURMAN: { enabled: true, bagCount: '1', price: '400' } },
      },
      LIMITS,
    );
    expect(result.request).toBeNull();
    expect(result.errors.lines?.GURMAN?.price).toBe('ponuda.err.priceRange');
    // The valid STANDARD slot carries no error.
    expect(result.errors.lines?.STANDARD).toBeUndefined();
  });

  it('per-slot integer errors land under their category', () => {
    const result = validateTemplateDraft(
      {
        ...valid,
        lines: {
          ...valid.lines,
          STANDARD: { enabled: true, bagCount: 'tri', price: '400' },
          GURMAN: { enabled: true, bagCount: '1', price: '-5' },
        },
      },
      LIMITS,
    );
    expect(result.request).toBeNull();
    expect(result.errors.lines?.STANDARD?.bagCount).toBe('ponuda.err.bagCount');
    expect(result.errors.lines?.GURMAN?.price).toBe('ponuda.err.price');
  });

  it('a zero bag count on an enabled slot is rejected', () => {
    const result = validateTemplateDraft(
      {
        ...valid,
        lines: { ...valid.lines, STANDARD: { enabled: true, bagCount: '0', price: '400' } },
      },
      LIMITS,
    );
    expect(result.errors.lines?.STANDARD?.bagCount).toBe('ponuda.err.bagCount');
  });

  it('accepts a MANUAL draft with an empty day set and carries publishMode', () => {
    const result = validateTemplateDraft(
      { ...valid, publishMode: 'MANUAL', daysOfWeek: [] },
      LIMITS,
    );
    expect(result.errors).toEqual({});
    expect(result.request?.publishMode).toBe('MANUAL');
    expect(result.request?.daysOfWeek).toEqual([]);
  });

  it('still rejects an AUTO draft with no days (the days error stands)', () => {
    const result = validateTemplateDraft({ ...valid, publishMode: 'AUTO', daysOfWeek: [] }, LIMITS);
    expect(result.request).toBeNull();
    expect(result.errors.daysOfWeek).toBe('ponuda.err.days');
  });

  it('rejects an inverted or equal pickup window', () => {
    expect(
      validateTemplateDraft({ ...valid, windowEndLocal: '18:00' }, LIMITS).errors.windowEndLocal,
    ).toBe('ponuda.err.window');
    expect(
      validateTemplateDraft({ ...valid, windowEndLocal: '17:00' }, LIMITS).errors.windowEndLocal,
    ).toBe('ponuda.err.window');
  });

  it('rejects a non-hour-granularity or garbage publishTimeLocal', () => {
    expect(
      validateTemplateDraft({ ...valid, publishTimeLocal: '14:30' }, LIMITS).errors
        .publishTimeLocal,
    ).toBe('ponuda.err.publishTime');
    expect(
      validateTemplateDraft({ ...valid, publishTimeLocal: 'garbage' }, LIMITS).errors
        .publishTimeLocal,
    ).toBe('ponuda.err.publishTime');
  });

  it('rejects a publish time at or after the window start', () => {
    const result = validateTemplateDraft(
      {
        ...valid,
        windowStartLocal: '19:30',
        windowEndLocal: '20:30',
        publishTimeLocal: '20:00',
      },
      LIMITS,
    );
    expect(result.request).toBeNull();
    expect(result.errors.publishTimeLocal).toBe('ponuda.err.publishTime');
  });

  it('round-trips a valid publishTimeLocal into the built request', () => {
    const result = validateTemplateDraft({ ...valid, publishTimeLocal: '09:00' }, LIMITS);
    expect(result.errors).toEqual({});
    expect(result.request?.publishTimeLocal).toBe('09:00');
  });

  it('with no limits loaded the range check is skipped (schema rules still apply)', () => {
    const result = validateTemplateDraft(
      {
        ...valid,
        lines: { ...valid.lines, GURMAN: { enabled: true, bagCount: '1', price: '400' } },
      },
      [],
    );
    // Out of range for GURMAN, but the client can't know without the limits —
    // the API's 422 stays the backstop.
    expect(result.errors).toEqual({});
    expect(result.request).not.toBeNull();
  });
});
