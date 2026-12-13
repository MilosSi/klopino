import { sql } from 'drizzle-orm';
import {
  date,
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { buyers } from './buyer';
import { dailyOffers } from './daily-offer';
import { collectedViaEnum, reservationStatusEnum, venueCancelReasonEnum } from './enums';
import { venues } from './venue';

export const reservations = pgTable(
  'reservations',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    dailyOfferId: uuid('daily_offer_id')
      .notNull()
      .references(() => dailyOffers.id, { onDelete: 'restrict' }),
    // denormalized so venue-scoped queries / IDOR checks never join through offers
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'restrict' }),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'restrict' }),
    // denormalized offer date — backs code uniqueness and the O11 per-day limit
    date: date('date').notNull(),
    code: text('code').notNull(),
    status: reservationStatusEnum('status').notNull().default('RESERVED'),
    collectedVia: collectedViaEnum('collected_via'),
    swipeAt: timestamp('swipe_at', { withTimezone: true }),
    swipeLat: doublePrecision('swipe_lat'),
    swipeLng: doublePrecision('swipe_lng'),
    noShowMarkedAt: timestamp('no_show_marked_at', { withTimezone: true }),
    // Written only by the SET_CANCELLATION_REASON effect on a venue cancel
    // (transition.ts, VENUE_CANCEL) — cancellationReason is set whenever
    // status becomes CANCELLED_BY_VENUE; cancellationNote only when the
    // reason is OTHER. Feeds the admin-only venue reliability score.
    cancellationReason: venueCancelReasonEnum('cancellation_reason'),
    cancellationNote: text('cancellation_note'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('reservations_code_per_venue_day')
      .on(t.venueId, t.date, t.code)
      .where(sql`${t.deletedAt} is null`),
    // Hot paths: auto-close sweep (status), O11 per-buyer count, offer joins.
    index('reservations_status_idx').on(t.status),
    index('reservations_buyer_id_idx').on(t.buyerId),
    index('reservations_daily_offer_id_idx').on(t.dailyOfferId),
  ],
);
