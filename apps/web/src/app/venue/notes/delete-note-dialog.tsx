import type { VenueNoteResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { useDeleteNote } from '../../../lib/notes';
import { Dialog } from '../../../ui/dialog';
import { DialogFooter, ErrorNote } from '../dialog-parts';

/** Confirm-and-delete for one napomena; the note vanishes from every targeted venue. */
export function DeleteNoteDialog({
  note,
  onClose,
}: {
  note: VenueNoteResponse;
  onClose: () => void;
}) {
  const { t } = useTranslation('venue');
  const deleteNote = useDeleteNote();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('napomene.deleteTitle')}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          deleteNote.mutate(note.id, { onSuccess: () => onClose() });
        }}
        className="mt-4 space-y-3"
      >
        <p className="text-sm text-muted">{t('napomene.deleteBody')}</p>
        <ErrorNote error={deleteNote.error} />
        <DialogFooter
          onCancel={onClose}
          submitLabel={t('napomene.deleteConfirm')}
          pending={deleteNote.isPending}
        />
      </form>
    </Dialog>
  );
}
