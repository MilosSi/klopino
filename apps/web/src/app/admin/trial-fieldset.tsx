import { useTranslation } from 'react-i18next';
import type { ChainTrial } from '@so/contracts';
import { cn } from '../../lib/cn';
import { DatePicker } from '../../ui/date-picker';
import { trialDateBounds, type TrialDraft, type TrialMode } from './trial-draft';

const CHIP = 'rounded-full px-3.5 py-2 text-[13.5px]';
const CHIP_ON = 'bg-primary-strong font-bold text-on-primary';
const CHIP_OFF = 'border border-border bg-surface font-semibold text-muted';
const FIELD_LABEL = 'text-[13px] font-semibold text-muted';
const FIELD_HINT = 'text-[12.5px] text-muted';

/** Three-mode trial editor: „Do datuma" (default) / „Broj dana" / „Bez triala". */
export function TrialFieldset({
  draft,
  onChange,
  idPrefix,
}: {
  draft: TrialDraft;
  onChange: (next: TrialDraft) => void;
  idPrefix: string;
}) {
  const { t } = useTranslation('admin');
  const bounds = trialDateBounds(new Date());
  const set = (patch: Partial<TrialDraft>) => onChange({ ...draft, ...patch });
  const modeLabelId = `${idPrefix}-mode-label`;
  const startLabelId = `${idPrefix}-start-label`;

  const modeChip = (mode: TrialMode, label: string) => (
    <button
      type="button"
      aria-pressed={draft.mode === mode}
      onClick={() => set({ mode })}
      className={cn(CHIP, draft.mode === mode ? CHIP_ON : CHIP_OFF)}
    >
      {label}
    </button>
  );
  const startChip = (value: ChainTrial['trialStartMode'], label: string) => (
    <button
      type="button"
      aria-pressed={draft.startMode === value}
      onClick={() => set({ startMode: value })}
      className={cn(CHIP, draft.startMode === value ? CHIP_ON : CHIP_OFF)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-[7px]">
        <span id={modeLabelId} className={FIELD_LABEL}>
          {t('trialField.modeLabel')}
        </span>
        <div role="group" aria-labelledby={modeLabelId} className="flex flex-wrap gap-2">
          {modeChip('UNTIL', t('trialField.modeUntil'))}
          {modeChip('DAYS', t('trialField.modeDays'))}
          {modeChip('NONE', t('trialField.modeNone'))}
        </div>
      </div>

      {draft.mode === 'UNTIL' ? (
        <div className="flex flex-col gap-[7px]">
          <label htmlFor={`${idPrefix}-until`} className={FIELD_LABEL}>
            {t('trialField.untilLabel')}
          </label>
          <DatePicker
            id={`${idPrefix}-until`}
            value={draft.until}
            onChange={(iso) => set({ until: iso })}
            min={bounds.min}
            max={bounds.max}
            // WCAG 2.5.3 (Label in Name): aria-label overrides the associated
            // <label> as the accessible name, so it must match the visible
            // label text verbatim rather than carry a separate, longer string.
            ariaLabel={t('trialField.untilLabel')}
            placeholder={t('trialField.untilPlaceholder')}
          />
          <span className={FIELD_HINT}>{t('trialField.untilHint')}</span>
        </div>
      ) : null}

      {draft.mode === 'DAYS' ? (
        <>
          <div className="flex flex-col gap-[7px]">
            <label htmlFor={`${idPrefix}-days`} className={FIELD_LABEL}>
              {t('trialField.daysLabel')}
            </label>
            <input
              id={`${idPrefix}-days`}
              value={draft.days}
              inputMode="numeric"
              onChange={(event) => set({ days: event.target.value })}
              className="h-[42px] rounded-xl border border-border-strong bg-surface px-[13px] font-mono text-[15px] font-bold tabular-nums text-ink outline-none"
            />
            <span className={FIELD_HINT}>{t('trialField.daysHint')}</span>
          </div>
          <div className="flex flex-col gap-[7px]">
            <span id={startLabelId} className={FIELD_LABEL}>
              {t('trialField.startLabel')}
            </span>
            <div role="group" aria-labelledby={startLabelId} className="flex flex-wrap gap-2">
              {startChip('FIRST_PUBLISH', t('trialField.startFirstPublish'))}
              {startChip('ACTIVATION', t('trialField.startActivation'))}
            </div>
          </div>
        </>
      ) : null}

      {draft.mode === 'NONE' ? <p className={FIELD_HINT}>{t('trialField.noneHint')}</p> : null}
    </div>
  );
}
