import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api-client';
import { useVenueTemplates } from '../../lib/offer-templates';
import { OVERVIEW_KEY } from '../../lib/overview';
import { Dialog } from '../../ui/dialog';
import { Field } from '../../ui/field';
import { LocationPicker } from '../../ui/location-picker';
import { SelectMenu } from '../../ui/select-menu';
import { splitTemplates } from './offer/ponuda-logic';
import { DialogFooter, ErrorNote } from './dialog-parts';

const VENUE_TYPES = ['BAKERY', 'RESTAURANT', 'MARKET', 'PASTRY'] as const;

interface VenueForm {
  name: string;
  address: string;
  type: (typeof VENUE_TYPES)[number];
  lat: string;
  lng: string;
}

/** CHAIN_OWNER creates a venue — shared by Pregled quick actions and Lokali. */
export function AddVenueDialog({
  firstVenueId,
  onClose,
  onDone,
}: {
  /** Any existing venue id — reads the chain default so we can warn that the new
   *  venue will auto-publish. Null before the chain has its first venue. */
  firstVenueId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('venue');
  const client = useQueryClient();
  // A brand-new venue inherits the chain default (usesChainDefault=true). If that
  // default is active + AUTO, the venue starts auto-publishing on the next tick —
  // warn so the owner can pause it if they aren't ready (behavior itself unchanged).
  const templates = useVenueTemplates(firstVenueId ?? '');
  const chainDefault = templates.data ? splitTemplates(templates.data).chainDefault : null;
  const willAutoPublish =
    chainDefault !== null && chainDefault.active && chainDefault.publishMode === 'AUTO';
  const [form, setForm] = useState<VenueForm>({
    name: '',
    address: '',
    type: 'BAKERY',
    lat: '',
    lng: '',
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [pinError, setPinError] = useState(false);
  const ids = {
    name: useId(),
    address: useId(),
    type: useId(),
    lat: useId(),
    lng: useId(),
  };

  const set = (key: keyof VenueForm) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // lat/lng share `set` with the other fields, but typing into them should
  // also clear a standing pin error — a stale role=alert while the user is
  // actively fixing the pin is a bad screen-reader experience.
  const setCoord = (key: 'lat' | 'lng') => (value: string) => {
    set(key)(value);
    setPinError(false);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const latNum = Number(form.lat);
    const lngNum = Number(form.lng);
    // Hand-rolled rather than reusing venueCreateRequestSchema: a schema pass
    // validates SHAPE (lat/lng are numbers in range), but can't express "a
    // pin was actually placed" — lat 0/lng 0 is schema-valid, and an empty
    // string needs a pre-coercion check before it ever reaches the schema.
    const hasPin =
      form.lat.trim() !== '' &&
      form.lng.trim() !== '' &&
      !Number.isNaN(latNum) &&
      !Number.isNaN(lngNum) &&
      Math.abs(latNum) <= 90 &&
      Math.abs(lngNum) <= 180;
    if (!hasPin) {
      setPinError(true);
      return;
    }
    setPinError(false);
    setPending(true);
    setError(null);
    try {
      await apiFetch('/venues', {
        method: 'POST',
        body: {
          name: form.name,
          address: form.address,
          type: form.type,
          lat: latNum,
          lng: lngNum,
        },
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ['venues'] }),
        client.invalidateQueries({ queryKey: OVERVIEW_KEY }),
      ]);
      onDone();
      onClose();
    } catch (cause) {
      setError(cause);
    } finally {
      setPending(false);
    }
  };

  const field = (
    id: string,
    labelKey: string,
    value: string,
    onChange: (value: string) => void,
    extra?: { inputMode?: 'numeric' | 'decimal'; required?: boolean },
  ): ReactNode => {
    const { required = true, ...rest } = extra ?? {};
    return (
      <Field
        id={id}
        label={t(labelKey)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        {...rest}
      />
    );
  };

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('dialog.addVenueTitle')}
    >
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        {willAutoPublish ? (
          <p
            role="note"
            className="rounded-md border border-warning bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning-ink"
          >
            {t('dialog.autoPublishWarning')}
          </p>
        ) : null}
        {field(ids.name, 'dialog.venueName', form.name, set('name'))}
        {field(ids.address, 'dialog.venueAddress', form.address, set('address'))}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.type} className="text-sm font-medium text-ink">
            {t('dialog.venueType')}
          </label>
          <SelectMenu
            id={ids.type}
            value={form.type}
            onValueChange={(next) => set('type')(next)}
            className="w-full"
            options={VENUE_TYPES.map((venueType) => ({
              value: venueType,
              label: t(`dialog.venueTypes.${venueType}`),
            }))}
          />
        </div>
        <LocationPicker
          lat={form.lat}
          lng={form.lng}
          onChange={(lat, lng) => {
            setForm((prev) => ({ ...prev, lat, lng }));
            setPinError(false);
          }}
        />
        {pinError ? (
          <p role="alert" className="text-xs text-danger-ink">
            {t('dialog.venuePinRequired')}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          {field(ids.lat, 'dialog.venueLat', form.lat, setCoord('lat'), {
            inputMode: 'decimal',
            required: false,
          })}
          {field(ids.lng, 'dialog.venueLng', form.lng, setCoord('lng'), {
            inputMode: 'decimal',
            required: false,
          })}
        </div>
        <ErrorNote error={error} />
        <DialogFooter
          onCancel={onClose}
          submitLabel={t('dialog.addVenueSubmit')}
          pending={pending}
        />
      </form>
    </Dialog>
  );
}
