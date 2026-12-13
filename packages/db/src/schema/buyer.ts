import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { isCanonicalEmail, timestamps } from './_shared';
import { buyerStatusEnum, localeEnum } from './enums';

export const buyers = pgTable(
  'buyers',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // Identity is email + password. `name` is a display name (NOT unique).
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    // Set when the buyer confirms their email; NULL until then. Reserving is
    // gated on this being non-null (domain checkCanReserve).
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    // Mandatory contact + S9 fallback lookup, but UNVERIFIED ⇒ NOT unique: a
    // unique unverified phone would let anyone squat a stranger's number.
    phone: text('phone').notNull(),
    // App language chosen at registration — system-initiated mail (ban notice)
    // is rendered in it; request-initiated mail takes the DTO locale instead.
    locale: localeEnum('locale').notNull().default('sr'),
    status: buyerStatusEnum('status').notNull().default('ACTIVE'),
    banExpiresAt: timestamp('ban_expires_at', { withTimezone: true }),
    savedMealsCount: integer('saved_meals_count').notNull().default(0),
    // Inbox watermark: notifications at/before this instant count as seen —
    // the bell badge lights only for newer rows.
    notificationsSeenAt: timestamp('notifications_seen_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    // Partial unique (soft-delete aware): a deleted account frees its email for
    // reuse, mirroring the staff `users.email` treatment.
    uniqueIndex('buyers_email_unique')
      .on(t.email)
      .where(sql`${t.deletedAt} is null`),
    check('buyers_email_canonical', isCanonicalEmail(t.email)),
  ],
);
