import { sql } from 'drizzle-orm';
import { check, date, integer, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { bagCategoryEnum, dailyOfferStatusEnum } from './enums';
import { offerTemplates } from './offer-template';
import { venues } from './venue';

export const dailyOffers = pgTable(
  'daily_offers',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'cascade' }),
    // Provenance only: which template produced this offer. The offer
    // snapshots price/window/bagCount, so it never needs a *live* template —
    // reads must NOT filter the template by deletedAt. `set null` never fires
    // under soft delete (templates are soft-deleted, never hard-deleted).
    templateId: uuid('template_id').references(() => offerTemplates.id, {
      onDelete: 'set null',
    }),
    // Which category this offer sells — every insert names it explicitly.
    category: bagCategoryEnum('category').notNull(),
    date: date('date').notNull(),
    bagCountTotal: integer('bag_count_total').notNull(),
    bagCountRemaining: integer('bag_count_remaining').notNull(),
    price: integer('price').notNull(),
    windowStartUtc: timestamp('window_start_utc', { withTimezone: true }).notNull(),
    windowEndUtc: timestamp('window_end_utc', { withTimezone: true }).notNull(),
    status: dailyOfferStatusEnum('status').notNull().default('PUBLISHED'),
    ...timestamps(),
  },
  (t) => [
    check('daily_offers_remaining_nonneg', sql`${t.bagCountRemaining} >= 0`),
    check('daily_offers_remaining_lte_total', sql`${t.bagCountRemaining} <= ${t.bagCountTotal}`),
    // Makes auto-publish idempotent at the DB level: one live offer per venue
    // per day PER CATEGORY (a venue publishes up to one offer per ladder
    // category each day). A chain-default template is shared by many
    // venues, so the key is the venue, not the template.
    uniqueIndex('daily_offers_venue_day_category')
      .on(t.venueId, t.date, t.category)
      .where(sql`${t.deletedAt} is null`),
  ],
);
