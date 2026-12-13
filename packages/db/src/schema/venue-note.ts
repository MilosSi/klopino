import { sql } from 'drizzle-orm';
import { date, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';
import { chains } from './chain';
import { users } from './user';
import { venues } from './venue';

/**
 * Venue note ("Napomena") — a day-bound message an owner
 * leaves for the shift on the Danas console. ONE row per note regardless of
 * how many venues it targets (join table below), so an edit applies everywhere
 * at once. `noteDate` is a Belgrade CALENDAR day (plain `date`, not
 * timestamptz — the local day IS the business key, same as daily_offers.date).
 * Body length (≤500) is enforced in @so/contracts.
 */
export const venueNotes = pgTable(
  'venue_notes',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    chainId: uuid('chain_id')
      .notNull()
      .references(() => chains.id, { onDelete: 'restrict' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    noteDate: date('note_date').notNull(),
    body: text('body').notNull(),
    ...timestamps(),
  },
  (t) => [
    // The history report reads a whole chain by date; Danas reads via the join.
    index('venue_notes_chain_date_idx').on(t.chainId, t.noteDate),
  ],
);

/** Which venues a note targets. Retargeting soft-deletes removed rows and
 *  inserts added ones — never a hard DELETE (app-wide soft-delete rule). */
export const venueNoteVenues = pgTable(
  'venue_note_venues',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    noteId: uuid('note_id')
      .notNull()
      .references(() => venueNotes.id, { onDelete: 'cascade' }),
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (t) => [
    // One ACTIVE link per (note, venue); a removed link can be re-added later.
    uniqueIndex('venue_note_venues_note_venue_unique')
      .on(t.noteId, t.venueId)
      .where(sql`${t.deletedAt} is null`),
    // Danas reads by venue; note-side reads resolve targets per note.
    index('venue_note_venues_venue_id_idx').on(t.venueId),
    index('venue_note_venues_note_id_idx').on(t.noteId),
  ],
);
