import {
  cancelReasonRequiresNote,
  VENUE_CANCEL_REASONS,
  type VenueCancelReason,
} from '@so/contracts';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../ui/dialog';
import {
  buildCancelRequest,
  isCancelDraftValid,
  NOTE_MAX,
  type CancelReasonDraft,
  type CancelReasonRequest,
} from './cancel-reason-logic';
import { DialogFooter, ErrorNote } from './dialog-parts';

/**
 * Shared reason picker for both venue-initiated cancellations: a single row
 * cancel and the destructive "close today" path. The caller owns the mutation
 * (matches OfferDialog's idiom: mounted only while open, unmounts to reset).
 */
export function CancelReasonDialog({
  onClose,
  onConfirm,
  pending,
  error,
  title,
  confirmLabel,
}: {
  onClose: () => void;
  onConfirm: (request: CancelReasonRequest) => void;
  pending: boolean;
  error?: unknown;
  title: string;
  confirmLabel: string;
}) {
  const { t } = useTranslation('venue');
  const [draft, setDraft] = useState<CancelReasonDraft>({
    reason: VENUE_CANCEL_REASONS[0],
    note: '',
  });
  const groupId = useId();
  const requiresNote = cancelReasonRequiresNote(draft.reason);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isCancelDraftValid(draft)) return;
    onConfirm(buildCancelRequest(draft));
  };

  const setReason = (reason: VenueCancelReason) => setDraft((prev) => ({ ...prev, reason }));
  const setNote = (note: string) => setDraft((prev) => ({ ...prev, note }));

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
    >
      <form onSubmit={submit} className="mt-4 space-y-4">
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">
            {t('cancelReason.reasonLabel')}
          </legend>
          {VENUE_CANCEL_REASONS.map((reason) => {
            const optionId = `${groupId}-${reason}`;
            return (
              <label
                key={reason}
                htmlFor={optionId}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border-strong px-3.5 py-2.5 text-sm font-medium text-ink transition-colors has-[:checked]:border-primary-strong has-[:checked]:bg-primary/5"
              >
                <input
                  type="radio"
                  id={optionId}
                  name={groupId}
                  value={reason}
                  checked={draft.reason === reason}
                  onChange={() => setReason(reason)}
                  className="h-4 w-4 accent-primary-strong"
                />
                {t(`cancelReason.${reason}`)}
              </label>
            );
          })}
        </fieldset>

        {requiresNote ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${groupId}-note`} className="text-sm font-medium text-ink">
              {t('cancelReason.noteLabel')}
            </label>
            <textarea
              id={`${groupId}-note`}
              value={draft.note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={NOTE_MAX}
              rows={3}
              required
              aria-describedby={`${groupId}-note-hint`}
              className="w-full rounded-lg border border-border-strong bg-surface-2 px-3.5 py-2.5 text-ink transition-colors placeholder:text-muted focus:border-primary-strong"
              placeholder={t('cancelReason.notePlaceholder')}
            />
            <p className="text-right text-xs text-muted">
              {draft.note.length}/{NOTE_MAX}
            </p>
            {/* A hint, not an error: while empty the submit is simply disabled —
                danger styling would scold before the user even started typing. */}
            <p id={`${groupId}-note-hint`} className="text-xs text-muted">
              {t('cancelReason.noteRequired')}
            </p>
          </div>
        ) : null}

        <ErrorNote error={error} />
        <DialogFooter
          onCancel={onClose}
          submitLabel={confirmLabel}
          pending={pending}
          disabled={!isCancelDraftValid(draft)}
        />
      </form>
    </Dialog>
  );
}
