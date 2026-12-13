import type { ChainPricing } from '@so/contracts';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useUpdateChainPricing } from '../../lib/admin-chains';
import { formatBagFee, parsePositiveInt } from '../../lib/bag-fee';
import { CURRENCY_UNIT, formatDate, formatPrice } from '../../lib/format';
import { Dialog } from '../../ui/dialog';
import { BagFeeField, FeeModelSwitch } from './bag-fee-field';
import { bagFeeInputFrom, toFeeModelFields } from './bag-fee-input';
import { periodLabel, periodStart } from './chain-period';

/**
 * Cenovnik lanca · uređivanje. New values apply from the
 * NEXT invoice — the note names the exact date from the pending row the API
 * returns (or the first of next month before any change is scheduled).
 */
export function PricingDialog({
  open,
  onOpenChange,
  chainId,
  chainName,
  venueCount,
  pricing,
  currentPeriod,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chainId: string;
  chainName: string;
  venueCount: number;
  pricing: ChainPricing;
  /** The running billing period, as the API computed it. */
  currentPeriod: string;
}) {
  const { t, i18n } = useTranslation('admin');
  const update = useUpdateChainPricing(chainId);

  // The parent mounts this dialog fresh per open (conditional render), so the
  // initializers prefill from the pending row when a change is scheduled.
  const prefill = pricing.pending ?? pricing.current;
  const [bagFee, setBagFee] = useState(() =>
    bagFeeInputFrom(prefill, pricing.current, i18n.language),
  );
  const [monthlyFee, setMonthlyFee] = useState(String(prefill.monthlyFeePerVenue));

  const effectiveDate = periodStart(pricing.pending?.validFromPeriod ?? pricing.nextPeriod);
  // The either/or wire shape, or null while the field is invalid for its model.
  const bagFeeFields = toFeeModelFields(bagFee);
  const monthlyFeeValue = parsePositiveInt(monthlyFee);
  const valid = bagFeeFields !== null && monthlyFeeValue !== null;

  const save = () => {
    if (bagFeeFields === null || monthlyFeeValue === null) return;
    update.mutate(
      { ...bagFeeFields, monthlyFeePerVenue: monthlyFeeValue },
      {
        onSuccess: () => {
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('pricing.title', { name: chainName })}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[560px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      <p className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
        {t('venues.venuesCount', { count: venueCount })}
      </p>
      <div className="mt-[18px]">
        <FeeModelSwitch id="pricing-fee-model" input={bagFee} onChange={setBagFee} />
      </div>
      <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <BagFeeField
          id="pricing-bag-fee"
          input={bagFee}
          onChange={setBagFee}
          hint={t('pricing.currentValue', {
            value: formatBagFee(pricing.current, i18n.language),
          })}
        />
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="pricing-monthly-fee" className="text-[13px] font-semibold text-muted">
            {t('pricing.monthlyFeeLabel')}
          </label>
          <div className="flex h-[42px] items-center gap-2 rounded-xl border border-border-strong px-[13px]">
            <input
              id="pricing-monthly-fee"
              value={monthlyFee}
              inputMode="numeric"
              onChange={(event) => {
                setMonthlyFee(event.target.value);
              }}
              className="min-w-0 flex-1 bg-transparent font-mono text-[15px] font-bold tabular-nums text-ink outline-none"
            />
            <span className="text-[13px] text-muted">{CURRENCY_UNIT}</span>
          </div>
          <span className="text-[12.5px] text-muted">
            {t('pricing.currentValue', {
              value: formatPrice(pricing.current.monthlyFeePerVenue, i18n.language),
            })}
          </span>
        </div>
      </div>
      <div className="mt-4 rounded-[13px] bg-accent-soft px-[15px] py-[13px] text-[13px] leading-normal text-accent-ink">
        <Trans
          t={t}
          i18nKey="pricing.note"
          values={{
            date: formatDate(effectiveDate, i18n.language),
            month: periodLabel(currentPeriod, i18n.language),
          }}
          components={{ b: <b /> }}
        />
      </div>
      {pricing.pending ? (
        <p className="mt-2.5 text-[13px] font-semibold text-ink">
          {t('pricing.pendingLine', {
            date: formatDate(periodStart(pricing.pending.validFromPeriod), i18n.language),
          })}
        </p>
      ) : null}
      <div className="mt-3.5 border-t border-border pt-3.5 text-[13px] text-muted">
        <p className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.08em]">
          {t('pricing.historyTitle')}
        </p>
        {pricing.history.map((row) => (
          <div key={row.validFromPeriod} className="flex justify-between gap-2.5 py-0.5">
            <span>
              {t('pricing.historyFrom', {
                date: formatDate(periodStart(row.validFromPeriod), i18n.language),
              })}
            </span>
            <span className="tabular-nums">
              {t('pricing.historyValues', {
                bagFee: formatBagFee(row, i18n.language),
                monthlyFee: formatPrice(row.monthlyFeePerVenue, i18n.language),
              })}
            </span>
          </div>
        ))}
      </div>
      {update.isError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {t('pricing.error')}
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
          {t('pricing.cancel')}
        </button>
        <button
          type="button"
          disabled={!valid || update.isPending}
          onClick={save}
          className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
        >
          {t('pricing.confirm')}
        </button>
      </div>
    </Dialog>
  );
}
