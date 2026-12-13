import { sql } from 'drizzle-orm';
import { index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { buyers } from './buyer';
import { venues } from './venue';

/**
 * Push notifications + favorites.
 *
 * Expo push token per buyer device. Registered ONLY while the Profil
 * „Obaveštenja" toggle is on (the client unregisters on toggle-off/logout);
 * a token that Expo reports dead is soft-deleted server-side.
 */
export const pushTokens = pgTable(
  'push_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'cascade' }),
    // Expo push token ("ExponentPushToken[…]") — opaque to us.
    token: text('token').notNull(),
    // 'ios' | 'android' (constrained in contracts; provenance/debug only).
    platform: text('platform').notNull(),
    // Device language ('sr'|'en'|'ru') — notification copy is composed in it.
    locale: text('locale').notNull().default('sr'),
    ...timestamps(),
  },
  (t) => [
    // A device token belongs to ONE buyer at a time; re-registering after a
    // soft delete (or by another account on a shared device) must work.
    uniqueIndex('push_tokens_token_unique')
      .on(t.token)
      .where(sql`${t.deletedAt} is null`),
    index('push_tokens_buyer_id_idx').on(t.buyerId),
  ],
);

/** Favorites: a buyer follows a venue to get its publish notifications. */
export const venueFollows = pgTable(
  'venue_follows',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'cascade' }),
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (t) => [
    // One LIVE follow per buyer+venue; unfollow = soft delete, refollow = new row.
    uniqueIndex('venue_follows_buyer_venue_unique')
      .on(t.buyerId, t.venueId)
      .where(sql`${t.deletedAt} is null`),
    // Publish fan-out reads by venue.
    index('venue_follows_venue_id_idx').on(t.venueId),
  ],
);

/**
 * Idempotency ledger for sends: one row per (kind, subject, buyer) — the
 * unique index makes cron re-runs and double deliveries no-ops, the same
 * insert-first pattern the state machine uses. Append-only.
 */
export const pushEvents = pgTable(
  'push_events',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // WINDOW_REMINDER | NO_SHOW_QUESTION | VENUE_CANCELLED | OFFER_PUBLISHED |
    // BAN_LIFTED | DISPUTE_RESOLVED (union lives in @so/contracts).
    kind: text('kind').notNull(),
    // The id the send is about (reservation/offer/buyer/dispute).
    subjectId: uuid('subject_id').notNull(),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'cascade' }),
    // The composed copy AS SENT (device locale at send time) — the in-app
    // inbox renders straight from here; null on pre-inbox rows.
    title: text('title'),
    body: text('body'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('push_events_dedup').on(t.kind, t.subjectId, t.buyerId)],
);
