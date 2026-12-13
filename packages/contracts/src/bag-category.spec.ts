import { bagCategoryLimitResponseSchema, offerTemplateLinesSchema } from './bag-category';

describe('bagCategoryLimitResponseSchema', () => {
  it('accepts a limit row and rejects a non-category', () => {
    expect(
      bagCategoryLimitResponseSchema.safeParse({
        category: 'GURMAN',
        minPrice: 701,
        maxPrice: 1000,
      }).success,
    ).toBe(true);
    expect(
      bagCategoryLimitResponseSchema.safeParse({ category: 'MEGA', minPrice: 1, maxPrice: 2 })
        .success,
    ).toBe(false);
  });
});

describe('offerTemplateLinesSchema', () => {
  const line = { category: 'STANDARD' as const, bagCount: 3, price: 400 };

  it('accepts 1–3 unique-category lines', () => {
    expect(offerTemplateLinesSchema.safeParse([line]).success).toBe(true);
    expect(
      offerTemplateLinesSchema.safeParse([
        line,
        { ...line, category: 'PREMIUM' as const, price: 600 },
        { ...line, category: 'GURMAN' as const, price: 800 },
      ]).success,
    ).toBe(true);
  });

  it('rejects empty, duplicate-category and over-cap arrays', () => {
    expect(offerTemplateLinesSchema.safeParse([]).success).toBe(false);
    expect(offerTemplateLinesSchema.safeParse([line, line]).success).toBe(false);
    expect(
      offerTemplateLinesSchema.safeParse([
        line,
        { ...line, category: 'PREMIUM' as const, price: 600 },
        { ...line, category: 'GURMAN' as const, price: 800 },
        line,
      ]).success,
    ).toBe(false);
  });

  it('rejects non-positive counts and prices', () => {
    expect(offerTemplateLinesSchema.safeParse([{ ...line, bagCount: 0 }]).success).toBe(false);
    expect(offerTemplateLinesSchema.safeParse([{ ...line, price: 0 }]).success).toBe(false);
  });
});
