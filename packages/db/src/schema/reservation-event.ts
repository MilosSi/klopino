import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { reservationEventActorEnum } from './enums';
import { reservations } from './reservation';

// Append-only audit log — disputes are resolved by reading this. Never deleted;
// the soft-delete columns exist only for app-wide uniformity.
export const reservationEvents = pgTable(
  'reservation_events',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'restrict' }),
    event: text('event').notNull(),
    actor: reservationEventActorEnum('actor').notNull(),
    payload: jsonb('payload'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [index('reservation_events_reservation_id_idx').on(t.reservationId)],
);
