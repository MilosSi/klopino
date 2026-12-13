import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { isCanonicalEmail, timestamps } from './_shared';
import { chains } from './chain';
import { staffRoleEnum } from './enums';
import { venues } from './venue';

/**
 * Staff identity — permanent, NOT tied to a single venue, so it survives
 * a worker moving between venues. Replaces the old `venue_users`. One role per
 * account: CHAIN_OWNER (chain-scoped via `chainId`, no `user_venues` rows) or a
 * venue account (VENUE_OWNER/VENUE_STAFF, scoped by its `user_venues`
 * assignments). The role is authoritative here; assignments only list venues.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // Nullable: a platform ADMIN has no chain. Every other role MUST carry one
    // (enforced by the users_admin_no_chain CHECK below).
    chainId: uuid('chain_id').references(() => chains.id, { onDelete: 'restrict' }),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    name: text('name').notNull(),
    role: staffRoleEnum('role').notNull(),
    // Profile photo STORAGE KEY (avatars/<userId>/<uuid>.<ext>) — never a URL;
    // presigned GET URLs are minted per response. Old objects are deleted on
    // every change/account removal, so this always points at a live object.
    avatarKey: text('avatar_key'),
    // When the person set their OWN password (invite flow): at creation for
    // password-chosen-at-creation flows, or at reset completion for invited
    // owners. NULL = invited but never activated (gates resend-invite). The
    // migration backfills existing rows with createdAt so old accounts (whose
    // passwords were always user-chosen at creation) don't read as "never
    // activated".
    passwordSetAt: timestamp('password_set_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    // Email unique among live accounts; a soft-deleted account frees its email
    // so the same person can be re-invited.
    uniqueIndex('users_email_unique')
      .on(t.email)
      .where(sql`${t.deletedAt} is null`),
    // Only an ADMIN may have a null chain; chain/venue roles must be scoped.
    check('users_email_canonical', isCanonicalEmail(t.email)),
    check('users_admin_no_chain', sql`(${t.chainId} IS NOT NULL) OR (${t.role} = 'ADMIN')`),
  ],
);

/**
 * Venue assignment: which venues a venue account works in (may be
 * several). Worker mobility: leaving a venue sets `deletedAt` on the assignment,
 * never on the account. The role lives on `users`, so this is purely the link.
 */
export const userVenues = pgTable(
  'user_venues',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (t) => [
    // One active assignment per (user, venue); a deactivated one can be re-added.
    uniqueIndex('user_venues_user_venue_unique')
      .on(t.userId, t.venueId)
      .where(sql`${t.deletedAt} is null`),
    // accessibleVenueIds resolves a user's venues; reverse lookups by venue.
    index('user_venues_user_id_idx').on(t.userId),
    index('user_venues_venue_id_idx').on(t.venueId),
  ],
);
