import type { VenueNoteResponse, VenueResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../../ui/dialog';
import { NoteForm } from './note-form';

/** Create/edit one napomena in its own dialog (used standalone, e.g. from
 *  the notes strip). NotesManagerDialog instead swaps NoteForm into its own
 *  dialog rather than stacking a second one. */
export function NoteDialog({
  note,
  venues,
  onClose,
}: {
  note: VenueNoteResponse | null; // null = create
  venues: Pick<VenueResponse, 'id' | 'name'>[];
  onClose: () => void;
}) {
  const { t } = useTranslation('venue');

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={note !== null ? t('napomene.editTitle') : t('napomene.addTitle')}
    >
      <NoteForm note={note} venues={venues} onDone={onClose} onCancel={onClose} />
    </Dialog>
  );
}
