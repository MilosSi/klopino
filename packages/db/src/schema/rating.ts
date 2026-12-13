import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { buyers } from './buyer';
import { reservations } from './reservation';
import { venues } from './venue';

/**
 * O14 — bag ratings, 1–5 stars, one per COLLECTED reservation.
 *
 * A rating row is an immutable fact (like a BillingItem): whether it COUNTS is
 * derived at query time from the reservation's CURRENT status — the venue
 * marking a no-show silently drops it from the average, a dispute resolved in
 * the buyer's favor silently restores it. Nothing here is ever flipped.
 */
export const ratings = pgTable(
  'ratings',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'cascade' }),
    // Denormalized (via the reservation) so the browse aggregate never joins
    // through daily_offers.
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'cascade' }),
    stars: smallint('stars').notNull(),
    ...timestamps(),
  },
  (t) => [
    check('ratings_stars_range', sql`${t.stars} BETWEEN 1 AND 5`),
    // One LIVE rating per reservation — no edits in MVP, one shot.
    uniqueIndex('ratings_reservation_unique')
      .on(t.reservationId)
      .where(sql`${t.deletedAt} is null`),
    // The browse aggregate reads by venue.
    index('ratings_venue_id_idx').on(t.venueId),
  ],
);
