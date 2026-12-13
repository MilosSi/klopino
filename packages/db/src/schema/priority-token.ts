import { sql } from 'drizzle-orm';
import { index, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { buyers } from './buyer';
import { priorityTokenSourceEnum } from './enums';
import { reservations } from './reservation';
import { venues } from './venue';

/**
 * O13 — priority reservation tokens.
 *
 * Earned when a venue wrongs a locked-in buyer (late cancel / lost-then-won
 * no-show dispute). The partial unique on source_reservation_id is the earn
 * LEDGER: a cron re-run or retried admin resolve can never mint twice from
 * one wrong (insert-first, like push_events). Aiming at a venue sets
 * target_venue_id + armed_at; the publish hook consumes armed tokens FIFO by
 * armed_at through the normal reservation create flow and stamps
 * consumed_reservation_id. Expiry is read-side only (expires_at > now()).
 */
export const priorityTokens = pgTable(
  'priority_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'cascade' }),
    source: priorityTokenSourceEnum('source').notNull(),
    // The wrong this token compensates — and the idempotency key of earning.
    sourceReservationId: uuid('source_reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // Armed = aimed at a venue, waiting for its next publish. NULL = unaimed.
    targetVenueId: uuid('target_venue_id').references(() => venues.id, {
      onDelete: 'set null',
    }),
    armedAt: timestamp('armed_at', { withTimezone: true }),
    // Spent: the reservation the publish hook created with this token.
    consumedReservationId: uuid('consumed_reservation_id').references(() => reservations.id),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('priority_tokens_source_reservation_unique')
      .on(t.sourceReservationId)
      .where(sql`${t.deletedAt} is null`),
    // The publish hook reads armed tokens by venue.
    index('priority_tokens_target_venue_idx').on(t.targetVenueId),
    index('priority_tokens_buyer_id_idx').on(t.buyerId),
  ],
);
