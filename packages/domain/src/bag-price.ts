// Category price ranges are DATA (bag_category_limits, seeded, admin-
// changeable without a release) — the domain only owns the comparison rule.
export interface BagCategoryLimit {
  readonly minPrice: number;
  readonly maxPrice: number;
}

export type BagPriceCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'BAG_PRICE_OUT_OF_RANGE' };

/** Inclusive on both ends; ranges are configured non-overlapping (500→STANDARD, 700→PREMIUM). */
export function checkBagPrice(price: number, limit: BagCategoryLimit): BagPriceCheck {
  if (price >= limit.minPrice && price <= limit.maxPrice) return { ok: true };
  return { ok: false, reason: 'BAG_PRICE_OUT_OF_RANGE' };
}
