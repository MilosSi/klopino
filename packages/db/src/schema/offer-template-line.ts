import { sql } from 'drizzle-orm';
import { check, integer, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { bagCategoryEnum } from './enums';
import { offerTemplates } from './offer-template';

/**
 * One line per platform category a venue sells — (category, price, count).
 * The template head keeps the single schedule/window; the price RANGE rule
 * (bag_category_limits) is enforced at write time in the API, not by a CHECK —
 * the range is admin-changeable data, and pre-existing rows must never block
 * a range change.
 */
export const offerTemplateLines = pgTable(
  'offer_template_lines',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    templateId: uuid('template_id')
      .notNull()
      .references(() => offerTemplates.id, { onDelete: 'cascade' }),
    category: bagCategoryEnum('category').notNull(),
    bagCount: integer('bag_count').notNull(),
    price: integer('price').notNull(),
    ...timestamps(),
  },
  (t) => [
    check('offer_template_lines_bag_count_pos', sql`${t.bagCount} >= 1`),
    check('offer_template_lines_price_pos', sql`${t.price} >= 1`),
    // Max ONE live line per category per template — the natural 3-line cap.
    uniqueIndex('offer_template_lines_one_per_category')
      .on(t.templateId, t.category)
      .where(sql`${t.deletedAt} is null`),
  ],
);
