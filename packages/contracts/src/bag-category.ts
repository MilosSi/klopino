import { BAG_CATEGORIES } from '@so/domain';
import { z } from 'zod';

// Platform price ranges per category — seeded data read from
// bag_category_limits, exposed read-only to the venue panel.
export const bagCategoryLimitResponseSchema = z.object({
  category: z.enum(BAG_CATEGORIES),
  minPrice: z.number().int(),
  maxPrice: z.number().int(),
});
export type BagCategoryLimitResponse = z.infer<typeof bagCategoryLimitResponseSchema>;

export const offerTemplateLineSchema = z.object({
  category: z.enum(BAG_CATEGORIES),
  bagCount: z.number().int().positive(),
  price: z.number().int().positive(),
});
export type OfferTemplateLine = z.infer<typeof offerTemplateLineSchema>;

/** 1–3 lines, one per category. Range check happens server-side vs bag_category_limits. */
export const offerTemplateLinesSchema = z
  .array(offerTemplateLineSchema)
  .min(1)
  .max(BAG_CATEGORIES.length)
  .refine((lines) => new Set(lines.map((l) => l.category)).size === lines.length, {
    message: 'one line per category',
  });
