import { PencilSimple, X } from '@phosphor-icons/react';
import type { VenueNoteResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { roleLabelKey } from '../../../lib/role-label';
import { IconButton } from '../../../ui/icon-button';

/** One napomena sticker: paper, pin, tilt, handwriting body. */
export function NoteSticker({
  note,
  onEdit,
  onDelete,
}: {
  note: VenueNoteResponse;
  onEdit: (note: VenueNoteResponse) => void;
  onDelete: (note: VenueNoteResponse) => void;
}) {
  const { t } = useTranslation('venue');
  const scope =
    note.venues.length === 1
      ? note.venues[0]?.name
      : t('napomene.venueCount', { count: note.venues.length });
  return (
    <article className="note-sticker w-[300px] max-w-full px-4 pb-3 pt-5 text-note-ink">
      <span className="note-sticker-pin" aria-hidden="true" />
      <p className="font-note min-h-[3em] text-[17px] leading-[1.45]">{note.body}</p>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-dashed border-note-meta/45 pt-1.5 text-[11px] text-note-meta">
        <span className="flex flex-col">
          <b className="text-xs font-semibold text-note-ink">
            {note.author.name} · {t(roleLabelKey(note.author.role))}
          </b>
          <span>{scope}</span>
        </span>
        <span className="flex gap-1">
          {note.canEdit ? (
            <IconButton label={t('napomene.edit')} onClick={() => onEdit(note)}>
              <PencilSimple size={15} aria-hidden="true" />
            </IconButton>
          ) : null}
          {note.canDelete ? (
            <IconButton
              label={t('napomene.delete')}
              variant="danger"
              onClick={() => onDelete(note)}
            >
              <X size={15} aria-hidden="true" />
            </IconButton>
          ) : null}
        </span>
      </div>
    </article>
  );
}
