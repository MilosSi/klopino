import { boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { refreshSubjectKindEnum } from './enums';

/**
 * Refresh tokens for both staff and buyers. The token itself is opaque
 * high-entropy; only its SHA-256 hash is stored. Rotation: a used token gets
 * `rotatedAt`; replaying a rotated/revoked token is reuse -> revoke the whole
 * `familyId`. Logout sets `revokedAt`.
 */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    subjectKind: refreshSubjectKindEnum('subject_kind').notNull(),
    subjectId: uuid('subject_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    familyId: uuid('family_id').notNull(),
    // „Zapamti me": staff sessions with remember get a persistent
    // refresh cookie (Max-Age = TTL); the flag lives on the row so ROTATION can
    // re-apply the long lifetime instead of silently downgrading to a session
    // cookie. Buyers ignore it (bearer flow).
    remember: boolean('remember').notNull().default(false),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index('refresh_tokens_token_hash_idx').on(t.tokenHash),
    index('refresh_tokens_subject_idx').on(t.subjectKind, t.subjectId),
    index('refresh_tokens_family_idx').on(t.familyId),
  ],
);
