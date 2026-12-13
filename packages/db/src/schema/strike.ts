import { index, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { buyers } from './buyer';
import { strikeReasonEnum } from './enums';
import { reservations } from './reservation';

export const strikes = pgTable(
  'strikes',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'restrict' }),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'restrict' }),
    reason: strikeReasonEnum('reason').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    // rolling expiry (default 90 days) computed by the domain
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // REMOVE_STRIKE sets deletedAt (soft delete) instead of a hard DELETE.
    ...timestamps(),
  },
  // Active-strike counting is per buyer.
  (t) => [index('strikes_buyer_id_idx').on(t.buyerId)],
);
