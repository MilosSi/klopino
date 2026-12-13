import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { users } from './user';

/**
 * Account-recovery tokens for staff/admin email+password accounts. The
 * token itself is opaque high-entropy and mailed to the user; only its SHA-256
 * is stored here — the raw token is NEVER persisted. Single-use: redemption sets
 * `consumedAt`; a re-request invalidates prior un-consumed tokens (PasswordReset
 * Service) so only the latest link is ever valid. `expiresAt` bounds the TTL.
 */
export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // restrict: a reset token must never outlive (or be orphaned from) its user;
    // soft-deleting a user keeps the row, hard-delete is blocked by the FK.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index('password_reset_tokens_token_hash_idx').on(t.tokenHash),
    index('password_reset_tokens_user_id_idx').on(t.userId),
  ],
);
