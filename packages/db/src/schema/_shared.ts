import { sql, type SQL } from 'drizzle-orm';
import { type AnyPgColumn, timestamp } from 'drizzle-orm/pg-core';

/**
 * Soft-delete + audit timestamps carried by every table. A "delete" sets
 * `deletedAt` — never a hard `DELETE` — and reads filter `deletedAt IS NULL` by
 * default (see `notDeleted` in the client). Returned as a factory so each table
 * gets its own fresh column builders (drizzle builders are stateful per table).
 */
export const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

/** CHECK body: an identity email is stored trimmed and lower-cased, so the
 *  partial unique index on it is also case-insensitive. */
export const isCanonicalEmail = (column: AnyPgColumn): SQL =>
  sql`${column} = lower(btrim(${column}))`;

/** CHECK body for a `YYYY-MM` billing period column (month 01–12). */
export const isBillingPeriod = (column: AnyPgColumn): SQL =>
  sql`${column} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`;
