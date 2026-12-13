import type { StaffContext } from './rbac';
import { belgradeDateISO } from './time';

// Venue notes ("Napomene") — pure permission rules. One-way, downward:
// owner-type roles author notes for their venues; staff only read. The caller
// resolves per-venue reachability with canAccessVenue; these predicates decide
// authorship/ownership questions only. Callers must also compose
// canEditNote/canCreateNote with isNoteDateWritable — a note is only writable
// while today/future-dated, checked against both its current date and any new date.

export interface VenueNoteRef {
  readonly authorId: string;
  readonly chainId: string;
}

/** Only owner-type staff author notes. ADMIN is deliberately out (MVP). */
export function canCreateNote(actor: StaffContext): boolean {
  return actor.role === 'CHAIN_OWNER' || actor.role === 'VENUE_OWNER';
}

/** Only the author edits — a chain owner may remove a foreign note, not rewrite it. */
export function canEditNote(actorUserId: string, actor: StaffContext, note: VenueNoteRef): boolean {
  return canCreateNote(actor) && actorUserId === note.authorId;
}

/** The author, plus the chain owner for any note in their own chain (top authority). */
export function canDeleteNote(
  actorUserId: string,
  actor: StaffContext,
  note: VenueNoteRef,
): boolean {
  if (canCreateNote(actor) && actorUserId === note.authorId) return true;
  return actor.role === 'CHAIN_OWNER' && actor.chainId === note.chainId;
}

/** Notes are written for today or a future Belgrade day — never the past.
 *  ISO date strings compare lexicographically, so `>=` is correct. */
export function isNoteDateWritable(noteDateISO: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(noteDateISO)) {
    throw new Error(`Invalid note date: "${noteDateISO}"`);
  }
  return noteDateISO >= belgradeDateISO(now);
}
