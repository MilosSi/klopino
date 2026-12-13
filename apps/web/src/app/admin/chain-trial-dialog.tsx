import type { ChainTrial } from '@so/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUpdateChainTrial } from '../../lib/admin-chains';
import { Dialog } from '../../ui/dialog';
import { useNow } from './dispute-sla';
import { toTrialTriple, trialDraftFrom, type TrialDraft } from './trial-draft';
import { TrialFieldset } from './trial-fieldset';

/**
 * Probni period · uređivanje. A SIBLING dialog of PricingDialog, not a
 * section inside it — the trial config has different semantics (a plain update
 * affecting only future trial starts) than the effective-dated cenovnik, and
 * mixing the two save buttons in one modal would blur that line.
 */
export function TrialDialog({
  open,
  onOpenChange,
  chainId,
  chainName,
  trial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chainId: string;
  chainName: string;
  trial: ChainTrial;
}) {
  const { t } = useTranslation('admin');
  const update = useUpdateChainTrial(chainId);
  const now = useNow();

  // Mounted fresh per open (conditional render) — the initializer prefills.
  const [draft, setDraft] = useState<TrialDraft>(() => trialDraftFrom(trial, now));

  const triple = toTrialTriple(draft);
  // The checkbox only means something with a FUTURE picked date — the
  // DatePicker's `min` bounds the CALENDAR, not a prefilled value that was
  // already future when stored and has since become today (or a directly
  // edited value the picker never validated). Trusting draft.until !== ''
  // alone let the checkbox enable on a same-day date, and the PATCH then
  // 400s on the applyToExistingVenues refine with only a generic error.
  const untilIsFuture =
    draft.mode === 'UNTIL' &&
    draft.until !== '' &&
    new Date(`${draft.until}T00:00:00`).getTime() > now;
  const [applyExisting, setApplyExisting] = useState(false);
  const applyChecked = applyExisting && untilIsFuture;

  const save = () => {
    if (triple === null) return;
    update.mutate(
      { ...triple, ...(applyChecked ? { applyToExistingVenues: true } : {}) },
      { onSuccess: () => onOpenChange(false) },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('trial.title', { name: chainName })}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[480px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      <div className="mt-[18px]">
        <TrialFieldset draft={draft} onChange={setDraft} idPrefix="chain-trial" />
      </div>
      <label className="mt-4 flex items-start gap-2.5 text-[13.5px] text-ink">
        <input
          type="checkbox"
          checked={applyChecked}
          disabled={!untilIsFuture}
          onChange={(event) => {
            setApplyExisting(event.target.checked);
          }}
          className="mt-[3px]"
        />
        <span>
          {t('trial.applyExisting')}
          <span className="block text-[12.5px] text-muted">{t('trial.applyExistingHint')}</span>
        </span>
      </label>
      <div className="mt-4 rounded-[13px] bg-accent-soft px-[15px] py-[13px] text-[13px] leading-normal text-accent-ink">
        {t('trial.note')}
      </div>
      {update.isError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {t('trial.error')}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2.5">
        <button
          type="button"
          onClick={() => {
            onOpenChange(false);
          }}
          className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
        >
          {t('trial.cancel')}
        </button>
        <button
          type="button"
          disabled={triple === null || update.isPending}
          onClick={save}
          className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
        >
          {t('trial.confirm')}
        </button>
      </div>
    </Dialog>
  );
}
