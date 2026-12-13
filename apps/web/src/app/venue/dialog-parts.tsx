import { useTranslation } from 'react-i18next';
import { errorMessageKey } from '../../lib/error-code';
import { Button } from '../../ui/button';

/** Shared cancel/submit footer for venue-area dialogs. */
export function DialogFooter({
  onCancel,
  submitLabel,
  pending,
  disabled,
}: {
  onCancel: () => void;
  submitLabel: string;
  pending: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation('venue');
  return (
    <div className="mt-5 flex justify-end gap-2">
      <Button variant="ghost" onClick={onCancel} disabled={pending}>
        {t('dialog.cancel')}
      </Button>
      <Button type="submit" variant="primary" disabled={pending || disabled}>
        {pending ? t('dialog.saving') : submitLabel}
      </Button>
    </div>
  );
}

/** Inline mutation error — always through the stable-code i18n mapping. */
export function ErrorNote({ error }: { error: unknown }) {
  const { t } = useTranslation('venue');
  if (!error) return null;
  return (
    <p role="alert" className="mt-3 text-sm text-danger-ink">
      {t(errorMessageKey(error))}
    </p>
  );
}
