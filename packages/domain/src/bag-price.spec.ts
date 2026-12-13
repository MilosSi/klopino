import { describe, expect, it } from 'vitest';
import { BAG_CATEGORIES } from './enums';
import { checkBagPrice, type BagCategoryLimit } from './bag-price';

describe('BAG_CATEGORIES', () => {
  it('is the locked 3-category ladder in order', () => {
    expect(BAG_CATEGORIES).toEqual(['STANDARD', 'PREMIUM', 'GURMAN']);
  });
});

describe('checkBagPrice (boundaries are inclusive, ranges never overlap)', () => {
  const limit: BagCategoryLimit = { minPrice: 501, maxPrice: 700 };
  it.each([[501], [700], [600]])('accepts %i inside the range', (price) => {
    expect(checkBagPrice(price, limit)).toEqual({ ok: true });
  });
  it.each([[500], [701], [0], [-1]])('rejects %i outside the range', (price) => {
    expect(checkBagPrice(price, limit)).toEqual({ ok: false, reason: 'BAG_PRICE_OUT_OF_RANGE' });
  });
});
