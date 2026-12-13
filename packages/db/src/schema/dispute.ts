import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { disputeStatusEnum } from './enums';
import { reservations } from './reservation';

export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'restrict' }),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    // opaque StorageService object keys (admin presigns via getDownloadUrl to view).
    // mandatory receipt on the photo path; null on a swipe auto-resolve.
    receiptPhotoKey: text('receipt_photo_key'),
    bagPhotoKey: text('bag_photo_key'),
    // The buyer's own "šta se desilo" text from the report form;
    // distinct from `notes`, which is the ADMIN's resolution note.
    buyerDescription: text('buyer_description'),
    status: disputeStatusEnum('status').notNull().default('OPEN'),
    resolvedBy: text('resolved_by'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    notes: text('notes'),
    // Decision override / storno — at most ONCE per dispute
    // (guarded on overridden_at IS NULL). `status` stays the EFFECTIVE outcome
    // (queue counts and PROVEN_FALSE_DISPUTE_STATUSES need zero changes);
    // status_before_override preserves what the first decision had been.
    overriddenBy: text('overridden_by'),
    overriddenAt: timestamp('overridden_at', { withTimezone: true }),
    overrideReason: text('override_reason'),
    statusBeforeOverride: disputeStatusEnum('status_before_override'),
    ...timestamps(),
  },
  (t) => [
    // One live dispute per reservation (a reservation is disputable once).
    uniqueIndex('disputes_one_per_reservation')
      .on(t.reservationId)
      .where(sql`${t.deletedAt} is null`),
  ],
);
