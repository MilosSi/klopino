import type { VenueDetailResponse } from '@so/contracts';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessageKey } from '../../../lib/error-code';
import { useUpdateVenueProfile } from '../../../lib/venue-profile';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { Field } from '../../../ui/field';
import { LocationPicker } from '../../../ui/location-picker';
import { SelectMenu } from '../../../ui/select-menu';
import { VENUE_TYPES, validateDraft, type Draft, type DraftErrors } from './venue-edit-validation';

function FieldError({ messageKey }: { messageKey: string | undefined }) {
  const { t } = useTranslation('venue');
  if (!messageKey) return null;
  return (
    <p role="alert" className="text-xs text-danger-ink">
      {t(messageKey)}
    </p>
  );
}

/** Edit the whitelisted venue profile; status stays platform-managed. */
export function VenueEditDialog({
  detail,
  onClose,
}: {
  detail: VenueDetailResponse;
  onClose: () => void;
}) {
  const { t } = useTranslation('venue');
  const update = useUpdateVenueProfile(detail.id);
  const [draft, setDraft] = useState<Draft>({
    name: detail.name,
    type: detail.type,
    address: detail.address,
    lat: String(detail.lat),
    lng: String(detail.lng),
    fiscalArticleName: detail.fiscalArticleName,
    bagDescription: detail.bagDescription ?? '',
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const ids = {
    name: useId(),
    type: useId(),
    address: useId(),
    lat: useId(),
    lng: useId(),
    fiscal: useId(),
    bagDescription: useId(),
  };

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((previous) => ({ ...previous, [key]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = validateDraft(draft);
    setErrors(result.errors);
    if (result.request) {
      update.mutate(result.request, { onSuccess: onClose });
    }
  };

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('lokali.editTitle', { venue: detail.name })}
    >
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div className="flex flex-col gap-1.5">
          <Field
            id={ids.name}
            label={t('lokali.field.name')}
            value={draft.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <FieldError messageKey={errors.name} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.type} className="text-sm font-medium text-ink">
            {t('lokali.field.type')}
          </label>
          <SelectMenu
            id={ids.type}
            value={draft.type}
            onValueChange={(next) => set('type', next as Draft['type'])}
            className="w-full"
            options={VENUE_TYPES.map((venueType) => ({
              value: venueType,
              label: t(`dialog.venueTypes.${venueType}`),
            }))}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Field
            id={ids.address}
            label={t('lokali.field.address')}
            value={draft.address}
            onChange={(e) => set('address', e.target.value)}
          />
          <FieldError messageKey={errors.address} />
        </div>

        <div className="space-y-2">
          <LocationPicker
            lat={draft.lat}
            lng={draft.lng}
            onChange={(lat, lng) => setDraft((previous) => ({ ...previous, lat, lng }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              id={ids.lat}
              label={t('lokali.field.lat')}
              inputMode="decimal"
              value={draft.lat}
              onChange={(e) => set('lat', e.target.value)}
            />
            <Field
              id={ids.lng}
              label={t('lokali.field.lng')}
              inputMode="decimal"
              value={draft.lng}
              onChange={(e) => set('lng', e.target.value)}
            />
          </div>
          <FieldError messageKey={errors.coords} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.bagDescription} className="text-sm font-medium text-ink">
            {t('lokali.field.bagDesc')}
          </label>
          <textarea
            id={ids.bagDescription}
            value={draft.bagDescription}
            onChange={(e) => set('bagDescription', e.target.value)}
            maxLength={500}
            rows={3}
            aria-describedby={`${ids.bagDescription}-hint`}
            className="w-full rounded-lg border border-border-strong bg-surface-2 px-3.5 py-2.5 text-ink transition-colors placeholder:text-muted focus:border-primary-strong"
            placeholder={t('lokali.field.bagDescPlaceholder')}
          />
          <div className="flex items-baseline justify-between gap-3">
            <p id={`${ids.bagDescription}-hint`} className="text-xs text-muted">
              {t('lokali.field.bagDescHint')}
            </p>
            <p className="text-xs text-muted">{draft.bagDescription.length}/500</p>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Field
            id={ids.fiscal}
            label={t('lokali.field.fiscal')}
            value={draft.fiscalArticleName}
            onChange={(e) => set('fiscalArticleName', e.target.value)}
            hint={t('lokali.fiscalHint')}
          />
          <FieldError messageKey={errors.fiscalArticleName} />
        </div>

        {update.isError ? (
          <p role="alert" className="text-sm text-danger-ink">
            {t(errorMessageKey(update.error))}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={update.isPending}>
            {t('dialog.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={update.isPending}>
            {update.isPending ? t('dialog.saving') : t('lokali.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
