import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { isBillingPeriod, timestamps } from './_shared';
import { chains } from './chain';
import { invoiceStatusEnum } from './enums';

// One invoice per chain per month. Lines (billing_items) carry venueId so
// the invoice can group per venue, but the total rolls up the whole chain.
export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    chainId: uuid('chain_id')
      .notNull()
      .references(() => chains.id, { onDelete: 'restrict' }),
    period: text('period').notNull(), // YYYY-MM
    total: integer('total').notNull(),
    status: invoiceStatusEnum('status').notNull().default('DRAFT'),
    /**
     * Legal document number `SO-{redni}/{godina}` — null while DRAFT,
     * assigned atomically in the DRAFT→ISSUED transaction (unique + retry).
     * The unique index is deliberately NOT partial on deleted_at: a document
     * number is never reused, even after a soft delete.
     */
    number: text('number'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('invoices_chain_period')
      .on(t.chainId, t.period)
      .where(sql`${t.deletedAt} is null`),
    uniqueIndex('invoices_number_unique').on(t.number),
    index('invoices_chain_id_idx').on(t.chainId),
    check('invoices_period_format', isBillingPeriod(t.period)),
  ],
);
