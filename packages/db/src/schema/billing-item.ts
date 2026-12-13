import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { isBillingPeriod, timestamps } from './_shared';
import { billingItemTypeEnum } from './enums';
import { reservations } from './reservation';
import { venues } from './venue';

// Derived facts generated from reservation outcomes — never hand-edited.
export const billingItems = pgTable(
  'billing_items',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'restrict' }),
    // null for monthly-fee items (not tied to a reservation)
    reservationId: uuid('reservation_id').references(() => reservations.id, {
      onDelete: 'restrict',
    }),
    type: billingItemTypeEnum('type').notNull(),
    amount: integer('amount').notNull(),
    period: text('period').notNull(), // YYYY-MM
    ...timestamps(),
  },
  (t) => [
    // Backstop against double-billing a reservation: at most one fee-bearing
    // item per reservation. BAG_FEE (normal collect/auto-close) and
    // DISPUTE_CORRECTION (buyer won a dispute) are mutually exclusive outcomes,
    // so a single partial unique index over both is correct. MONTHLY_FEE items
    // have a null reservationId and are unaffected (NULLs are distinct).
    uniqueIndex('billing_items_one_fee_per_reservation')
      .on(t.reservationId)
      .where(sql`${t.type} in ('BAG_FEE', 'DISPUTE_CORRECTION') and ${t.deletedAt} is null`),
    // One monthly base fee per venue per month.
    uniqueIndex('billing_items_one_monthly_fee_per_venue_period')
      .on(t.venueId, t.period)
      .where(sql`${t.type} = 'MONTHLY_FEE' and ${t.deletedAt} is null`),
    // Invoice generation sums per venue + period.
    index('billing_items_venue_period_idx').on(t.venueId, t.period),
    check('billing_items_period_format', isBillingPeriod(t.period)),
  ],
);
