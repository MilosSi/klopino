import { PushPin } from '@phosphor-icons/react';
import type { VenueNoteResponse, VenueResponse } from '@so/contracts';
import { belgradeDateISO } from '@so/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useScopedNotes } from '../../../lib/notes';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { DeleteNoteDialog } from './delete-note-dialog';
import { NoteForm } from './note-form';
import { NoteSticker } from './note-sticker';

/** Pregled entry point: today's + upcoming notes in the actor's scope, with
 *  edit/delete on each, plus the "Nova napomena" form. This is where
 *  tomorrow's note gets fixed before it goes live on Danas. */
export function NotesManagerDialog({
  venues,
  onClose,
}: {
  venues: Pick<VenueResponse, 'id' | 'name'>[];
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('venue');
  const today = belgradeDateISO(new Date());
  const notesQuery = useScopedNotes(today);
  const [form, setForm] = useState<{ note: VenueNoteResponse | null } | null>(null);
  const [deleting, setDeleting] = useState<VenueNoteResponse | null>(null);
  const notes = notesQuery.data ?? [];

  // Group by day so tomorrow's notes read separately from today's.
  // ISO date strings sort chronologically, so today comes first.
  const days = [...new Set(notes.map((note) => note.noteDate))].sort();
  const dayHeading = (dayISO: string) =>
    dayISO === today
      ? t('napomene.today')
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'full' }).format(
          new Date(`${dayISO}T00:00:00`),
        );

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={
          form === null
            ? t('napomene.managerTitle')
            : form.note !== null
              ? t('napomene.editTitle')
              : t('napomene.addTitle')
        }
        size="lg"
      >
        {form !== null ? (
          <NoteForm
            note={form.note}
            venues={venues}
            onDone={() => setForm(null)}
            onCancel={() => setForm(null)}
          />
        ) : (
          <div className="mt-4 space-y-4">
            <Button type="button" onClick={() => setForm({ note: null })}>
              <PushPin size={16} aria-hidden="true" />
              {t('napomene.add')}
            </Button>
            {notesQuery.isPending ? null : notes.length === 0 ? (
              <p className="text-sm text-muted">{t('napomene.empty')}</p>
            ) : (
              days.map((day) => (
                <div key={day}>
                  <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
                    {dayHeading(day)}
                  </p>
                  <div className="flex flex-wrap gap-[18px] pt-3">
                    {notes
                      .filter((note) => note.noteDate === day)
                      .map((note) => (
                        <NoteSticker
                          key={note.id}
                          note={note}
                          onEdit={(n) => setForm({ note: n })}
                          onDelete={setDeleting}
                        />
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Dialog>
      {deleting !== null ? (
        <DeleteNoteDialog note={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </>
  );
}
