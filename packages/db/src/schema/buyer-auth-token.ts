import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { buyers } from './buyer';
import { buyerTokenPurposeEnum } from './enums';

/**
 * Buyer account tokens — one table for both email verification and
 * password reset, told apart by `purpose`. The token itself is opaque
 * high-entropy and mailed to the buyer; only its SHA-256 is stored here — the
 * raw token is NEVER persisted. Single-use: redemption sets `consumedAt`; a
 * re-request invalidates prior un-consumed tokens of the same purpose so only
 * the latest link is ever valid. `expiresAt` bounds the TTL. This mirrors the
 * staff `password_reset_tokens` shape, buyer-scoped.
 */
export const buyerAuthTokens = pgTable(
  'buyer_auth_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // restrict: a token must never outlive (or be orphaned from) its buyer;
    // soft-deleting a buyer keeps the row, hard-delete is blocked by the FK.
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => buyers.id, { onDelete: 'restrict' }),
    purpose: buyerTokenPurposeEnum('purpose').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index('buyer_auth_tokens_token_hash_idx').on(t.tokenHash),
    index('buyer_auth_tokens_buyer_purpose_idx').on(t.buyerId, t.purpose),
  ],
);
