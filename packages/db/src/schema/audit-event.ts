import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { auditActionEnum } from './enums';
import { users } from './user';

/** Append-only platform-admin audit trail — for non-reservation
 *  admin actions (venue/buyer/invoice/onboarding). Complements reservation_events
 *  (the reservation legal record) and pino logs. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    // NULL = the system acted (e.g. the O5 auto-ban at the strike threshold).
    // Relaxed from NOT NULL because no sentinel "system user"
    // exists and inventing one would poison the users table; every
    // admin-driven write still records its admin.
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    action: auditActionEnum('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    payload: jsonb('payload'),
    ...timestamps(),
  },
  (t) => [
    index('audit_events_actor_idx').on(t.actorUserId),
    index('audit_events_target_idx').on(t.targetType, t.targetId),
  ],
);
