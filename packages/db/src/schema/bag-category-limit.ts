import { sql } from 'drizzle-orm';
import { check, integer, pgTable } from 'drizzle-orm/pg-core';
import { timestamps } from './_shared';
import { bagCategoryEnum } from './enums';

/**
 * Platform price ranges per category (minor units). SEEDED data, edited
 * in the DB without a release — the domain checkBagPrice consumes
 * these rows at template-write time. No soft-delete semantics: exactly one row
 * per category, keyed by the enum.
 */
export const bagCategoryLimits = pgTable(
  'bag_category_limits',
  {
    category: bagCategoryEnum('category').primaryKey(),
    minPrice: integer('min_price').notNull(),
    maxPrice: integer('max_price').notNull(),
    ...timestamps(),
  },
  (t) => [check('bag_category_limits_range_ordered', sql`${t.minPrice} <= ${t.maxPrice}`)],
);
