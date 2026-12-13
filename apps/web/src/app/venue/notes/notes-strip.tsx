import type { VenueNoteResponse, VenueResponse } from '@so/contracts';
import { useState } from 'react';
import { useVenueNotes } from '../../../lib/notes';
import { DeleteNoteDialog } from './delete-note-dialog';
import { NoteDialog } from './note-dialog';
import { NoteSticker } from './note-sticker';

/** The Danas strip: today's stickers between the page header and the console
 *  grid. Renders NOTHING when there are no notes (zero empty space). Notes
 *  change rarely (owner-authored), so no live polling — focus refetch is enough. */
export function NotesStrip({
  venueId,
  venues,
}: {
  venueId: string;
  venues: Pick<VenueResponse, 'id' | 'name'>[];
}) {
  const notesQuery = useVenueNotes(venueId);
  const [editing, setEditing] = useState<VenueNoteResponse | null>(null);
  const [deleting, setDeleting] = useState<VenueNoteResponse | null>(null);

  const notes = notesQuery.data ?? [];
  if (notes.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-[18px] px-0.5 pb-1 pt-2.5">
      {notes.map((note) => (
        <NoteSticker key={note.id} note={note} onEdit={setEditing} onDelete={setDeleting} />
      ))}
      {editing !== null ? (
        <NoteDialog note={editing} venues={venues} onClose={() => setEditing(null)} />
      ) : null}
      {deleting !== null ? (
        <DeleteNoteDialog note={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </div>
  );
}
