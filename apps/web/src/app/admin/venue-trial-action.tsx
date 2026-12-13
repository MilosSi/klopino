import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAdjustVenueTrial } from '../../lib/admin-chains';
import { toDateInputValue } from '../../lib/format';
import { DatePicker } from '../../ui/date-picker';
import { Dialog } from '../../ui/dialog';
import { ClockIcon } from './icons';
import { trialDateBounds } from './trial-draft';

export interface TrialActionVenue {
  id: string;
  name: string;
  address: string;
  status: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
  trialEndsAt: Date | null;
}

/**
 * „Podesi probni period": the 32×32 icon action (the lifecycle-actions
 * language) + a small dialog with a date input. Saving PATCHes the picked
 * date; „Ukini probni period" clears it to null. A TERMINATED venue is inert —
 * its trial is history, not an adjustable clock.
 */
export function VenueTrialAction({ venue }: { venue: TrialActionVenue }) {
  const { t } = useTranslation('admin');
  const adjust = useAdjustVenueTrial();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const bounds = trialDateBounds(new Date());

  if (venue.status === 'TERMINATED') return null;

  const openDialog = () => {
    adjust.reset();
    setDate(venue.trialEndsAt === null ? '' : toDateInputValue(venue.trialEndsAt));
    setOpen(true);
  };
  const closeDialog = () => {
    setOpen(false);
  };
  const save = (trialEndsAt: Date | null) => {
    adjust.mutate({ venueId: venue.id, trialEndsAt }, { onSuccess: closeDialog });
  };

  return (
    <>
      <button
        type="button"
        title={t('venues.actionTrial')}
        aria-label={t('venues.actionTrial')}
        onClick={openDialog}
        className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-muted"
      >
        <ClockIcon />
      </button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) closeDialog();
        }}
        title={t('venues.trialDialogTitle')}
        titleClassName="text-[21px] font-semibold"
        overlayClassName="bg-ink/45"
        contentClassName="admin-scope max-w-[420px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
      >
        <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
          {`${venue.name} · ${venue.address}`}
        </p>
        <div className="flex flex-col gap-2">
          <label
            htmlFor={`trial-ends-${venue.id}`}
            className="text-[13px] font-semibold text-muted"
          >
            {t('venues.trialDateLabel')}
          </label>
          <DatePicker
            id={`trial-ends-${venue.id}`}
            value={date}
            onChange={setDate}
            min={bounds.min}
            max={bounds.max}
            ariaLabel={t('venues.trialDateLabel')}
            placeholder={t('venues.trialDatePlaceholder')}
          />
          <span className="text-[12.5px] text-muted">{t('venues.trialNote')}</span>
        </div>
        {adjust.isError ? (
          <p role="alert" className="mt-3 text-sm text-danger-ink">
            {t('venues.trialError')}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={closeDialog}
            className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
          >
            {t('venues.cancel')}
          </button>
          {venue.trialEndsAt !== null ? (
            <button
              type="button"
              disabled={adjust.isPending}
              onClick={() => {
                save(null);
              }}
              className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-danger-ink disabled:opacity-50"
            >
              {t('venues.trialClear')}
            </button>
          ) : null}
          <button
            type="button"
            disabled={date === '' || adjust.isPending}
            onClick={() => {
              // Local midnight of the picked day — the admin thinks in
              // Belgrade calendar days, not UTC instants.
              save(new Date(`${date}T00:00:00`));
            }}
            className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
          >
            {t('venues.trialSave')}
          </button>
        </div>
      </Dialog>
    </>
  );
}
