import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { bagFeeValue, toFeeModelFields, type BagFeeInput, type FeeModel } from './bag-fee-input';
import { CURRENCY_UNIT } from '../../lib/format';

const LABEL_CLASS = 'text-[13px] font-semibold text-muted';

/**
 * Segmented „Fiksno / Procenat" switch. Rendered as its own
 * full-width row ABOVE the price grid so the two price columns stay aligned.
 * Switching only flips the model — each model's typed text is kept (see
 * `BagFeeInput`).
 */
export function FeeModelSwitch({
  id,
  input,
  onChange,
}: {
  id: string;
  input: BagFeeInput;
  onChange: (next: BagFeeInput) => void;
}) {
  const { t } = useTranslation('admin');

  const chip = (feeModel: FeeModel, label: string) => (
    <button
      type="button"
      aria-pressed={input.feeModel === feeModel}
      onClick={() => {
        if (input.feeModel !== feeModel) onChange({ ...input, feeModel });
      }}
      className={cn(
        'flex-1 rounded-full px-3 py-1.5 text-[13px]',
        input.feeModel === feeModel
          ? 'bg-primary-strong font-bold text-on-primary'
          : 'border border-border bg-surface font-semibold text-muted',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-[7px]">
      <span id={`${id}-label`} className={LABEL_CLASS}>
        {t('pricing.feeModelLabel')}
      </span>
      <div role="group" aria-labelledby={`${id}-label`} className="flex gap-1.5 sm:max-w-[360px]">
        {chip('FIXED', t('pricing.feeModel.fixed'))}
        {chip('PERCENT', t('pricing.feeModel.percent'))}
      </div>
    </div>
  );
}

/**
 * The single bag-fee amount field whose suffix follows the model (`RSD` ↔ `%`),
 * with an inline validation message + `aria-invalid` while the text is not a
 * valid amount for its model. `hint` renders under the field (e.g. „trenutno 80 RSD").
 */
export function BagFeeField({
  id,
  input,
  onChange,
  hint,
}: {
  id: string;
  input: BagFeeInput;
  onChange: (next: BagFeeInput) => void;
  hint?: string;
}) {
  const { t } = useTranslation('admin');
  const isPercent = input.feeModel === 'PERCENT';
  const invalid = toFeeModelFields(input) === null;
  const error = invalid
    ? isPercent
      ? t('pricing.percentInvalid')
      : t('pricing.amountInvalid')
    : null;

  return (
    <div className="flex flex-col gap-[7px]">
      <label htmlFor={id} className={LABEL_CLASS}>
        {t('pricing.bagFeeLabel')}
      </label>
      <div
        className={cn(
          'flex h-[42px] items-center gap-2 rounded-xl border px-[13px]',
          invalid ? 'border-danger-ink' : 'border-border-strong',
        )}
      >
        <input
          id={id}
          value={bagFeeValue(input)}
          inputMode={isPercent ? 'decimal' : 'numeric'}
          aria-invalid={invalid}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            onChange({
              ...input,
              values: { ...input.values, [input.feeModel]: event.target.value },
            });
          }}
          className="min-w-0 flex-1 bg-transparent font-mono text-[15px] font-bold tabular-nums text-ink outline-none"
        />
        <span className="text-[13px] text-muted">{isPercent ? '%' : CURRENCY_UNIT}</span>
      </div>
      {error ? (
        <span id={`${id}-error`} className="text-[12.5px] text-danger-ink">
          {error}
        </span>
      ) : null}
      {hint ? <span className="text-[12.5px] text-muted">{hint}</span> : null}
      {isPercent ? (
        <span className="text-[12.5px] leading-normal text-muted">{t('pricing.percentNote')}</span>
      ) : null}
    </div>
  );
}
