import type { BagCategory, OfferTemplateCreateRequest, OfferTemplateResponse } from '@so/contracts';
import { BAG_CATEGORIES } from '@so/contracts';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import { errorMessageKey } from '../../../lib/error-code';
import { localeTag } from '../../../lib/format';
import { useBagCategories } from '../../../lib/offer-templates';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { Field } from '../../../ui/field';
import { TimeInput } from '../../../ui/time-input';
import {
  draftFrom,
  validateTemplateDraft,
  type LineDraft,
  type TemplateDraft,
  type TemplateDraftErrors,
} from './ponuda-logic';

const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function FieldError({
  id,
  messageKey,
  values,
}: {
  id: string;
  messageKey: string | undefined;
  values?: Record<string, number>;
}) {
  const { t } = useTranslation('venue');
  if (!messageKey) return null;
  return (
    <p id={id} role="alert" className="text-xs text-danger-ink">
      {t(messageKey, values ?? {})}
    </p>
  );
}

/** Same chip pattern as the weekday/publishMode toggles. */
const chipClass = (active: boolean) =>
  cn(
    'h-10 rounded-[11px] border px-3 text-sm font-semibold transition-colors',
    active
      ? 'border-primary-strong bg-accent-soft text-primary-text'
      : 'border-border-strong bg-surface text-muted hover:bg-surface-2',
  );

/**
 * The template wizard one dialog for creating/editing a venue
 * override or the chain default. Prefilled from `initial` (create-own prefills
 * from the chain default so the owner only edits what differs). The bag
 * content is edited as three fixed category slots („Kese"); the request
 * carries `lines` only. Validation runs through the SAME contracts schema the
 * API enforces; only the per-category price range is re-checked client-side
 * against GET /bag-categories.
 */
export function TemplateDialog({
  title,
  initial,
  pending,
  submitError,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: OfferTemplateResponse | null;
  pending: boolean;
  submitError: unknown;
  onSubmit: (request: OfferTemplateCreateRequest) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('venue');
  const [draft, setDraft] = useState<TemplateDraft>(() => draftFrom(initial));
  const [errors, setErrors] = useState<TemplateDraftErrors>({});
  const limits = useBagCategories().data ?? [];
  const ids = {
    lines: useId(),
    windowStart: useId(),
    windowEnd: useId(),
    publishTime: useId(),
    daysError: useId(),
  };

  // Weekday chip labels come from Intl (2024-01-01 is a Monday) — locale-aware
  // without seven i18n keys.
  const dayShort = new Intl.DateTimeFormat(localeTag(i18n.language), {
    weekday: 'short',
    timeZone: 'UTC',
  });

  const set = <K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const setSlot = (category: BagCategory, patch: Partial<LineDraft>) =>
    setDraft((prev) => ({
      ...prev,
      lines: { ...prev.lines, [category]: { ...prev.lines[category], ...patch } },
    }));

  const toggleDay = (day: number) =>
    set(
      'daysOfWeek',
      draft.daysOfWeek.includes(day)
        ? draft.daysOfWeek.filter((existing) => existing !== day)
        : [...draft.daysOfWeek, day],
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = validateTemplateDraft(draft, limits);
    setErrors(result.errors);
    if (result.request) onSubmit(result.request);
  };

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
    >
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-ink">
            {t('ponuda.dialog.publishModeLabel')}
          </span>
          <div className="flex gap-1.5">
            {(['AUTO', 'MANUAL'] as const).map((mode) => {
              const active = draft.publishMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => set('publishMode', mode)}
                  className={cn(chipClass(active), 'flex-1')}
                >
                  {mode === 'AUTO'
                    ? t('ponuda.dialog.publishModeAuto')
                    : t('ponuda.dialog.publishModeManual')}
                </button>
              );
            })}
          </div>
        </div>

        {draft.publishMode === 'MANUAL' ? (
          <p className="rounded-md bg-surface-2 px-3 py-2 text-xs text-muted">
            {t('ponuda.dialog.publishModeManualNote')}
          </p>
        ) : null}

        {draft.publishMode === 'AUTO' ? (
          <fieldset aria-describedby={errors.daysOfWeek ? ids.daysError : undefined}>
            <legend className="mb-1.5 block text-sm font-medium text-ink">
              {t('ponuda.dialog.days')}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {ISO_WEEKDAYS.map((day) => {
                const selected = draft.daysOfWeek.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day)}
                    className={cn(chipClass(selected), 'min-w-[42px] px-2')}
                  >
                    {dayShort.format(new Date(Date.UTC(2024, 0, day)))}
                  </button>
                );
              })}
            </div>
            <FieldError id={ids.daysError} messageKey={errors.daysOfWeek} />
          </fieldset>
        ) : null}

        {/* „Kese" — the three category slots. One row per category:
            toggle chip; when enabled, count + price + the platform range hint. */}
        <div>
          <span className="mb-1.5 block text-sm font-medium text-ink">
            {t('ponuda.dialog.linesTitle')}
          </span>
          <div className="space-y-2.5">
            {BAG_CATEGORIES.map((category) => {
              const slot = draft.lines[category];
              const limit = limits.find((row) => row.category === category);
              const slotErrors = errors.lines?.[category];
              const slotId = `${ids.lines}-${category}`;
              return (
                <div
                  key={category}
                  className="rounded-[13px] border border-border bg-surface p-2.5"
                >
                  <button
                    type="button"
                    aria-pressed={slot.enabled}
                    onClick={() => setSlot(category, { enabled: !slot.enabled })}
                    className={cn(chipClass(slot.enabled), 'w-full text-left')}
                  >
                    {t(`bagCategory.${category}`)}
                  </button>
                  {slot.enabled ? (
                    <div className="mt-2.5 space-y-1.5">
                      <div className="grid grid-cols-2 gap-3">
                        <Field
                          id={`${slotId}-bagCount`}
                          label={t('ponuda.dialog.bagCount')}
                          inputMode="numeric"
                          value={slot.bagCount}
                          onChange={(e) => setSlot(category, { bagCount: e.target.value })}
                        />
                        <Field
                          id={`${slotId}-price`}
                          label={t('ponuda.dialog.price')}
                          inputMode="numeric"
                          value={slot.price}
                          placeholder={limit ? String(limit.minPrice) : undefined}
                          onChange={(e) => setSlot(category, { price: e.target.value })}
                        />
                      </div>
                      {limit ? (
                        <p className="text-xs text-muted">
                          {t('ponuda.dialog.rangeHint', {
                            min: limit.minPrice,
                            max: limit.maxPrice,
                          })}
                        </p>
                      ) : null}
                      <FieldError id={`${slotId}-bagCount-err`} messageKey={slotErrors?.bagCount} />
                      <FieldError
                        id={`${slotId}-price-err`}
                        messageKey={slotErrors?.price}
                        values={limit ? { min: limit.minPrice, max: limit.maxPrice } : undefined}
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <FieldError id={`${ids.lines}-err`} messageKey={errors.linesEmpty} />
        </div>

        <div>
          <div className="grid grid-cols-2 gap-3">
            <TimeInput
              label={t('ponuda.dialog.windowStart')}
              value={draft.windowStartLocal}
              onValueChange={(next) => set('windowStartLocal', next)}
            />
            <TimeInput
              label={t('ponuda.dialog.windowEnd')}
              value={draft.windowEndLocal}
              onValueChange={(next) => set('windowEndLocal', next)}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted">{t('ponuda.dialog.windowNote')}</p>
          <FieldError id={`${ids.windowEnd}-err`} messageKey={errors.windowEndLocal} />
        </div>

        {draft.publishMode === 'AUTO' ? (
          <div className="flex flex-col gap-1.5">
            <TimeInput
              label={t('ponuda.dialog.publishTime')}
              granularity="hour"
              value={draft.publishTimeLocal}
              onValueChange={(next) => set('publishTimeLocal', next)}
            />
            <p className="text-xs text-muted">{t('ponuda.dialog.publishTimeNote')}</p>
            <FieldError id={`${ids.publishTime}-err`} messageKey={errors.publishTimeLocal} />
          </div>
        ) : null}

        {/* Forward-only rule: a published day is a snapshot — say it, so the
            owner never fears breaking today's reservations from here. */}
        <p className="rounded-md bg-surface-2 px-3 py-2 text-xs text-muted">
          {t('ponuda.dialog.forwardNote')}
        </p>

        {submitError ? (
          <p role="alert" className="text-sm text-danger-ink">
            {t(errorMessageKey(submitError))}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {t('dialog.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t('dialog.saving') : t('ponuda.dialog.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
