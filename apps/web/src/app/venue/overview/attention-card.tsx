import { Bell, CaretRight, Flag, TrendUp, Warning } from '@phosphor-icons/react';
import type { AttentionSignalResponse } from '@so/contracts';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import { localeTag } from '../../../lib/format';
import { Card } from '../../../ui/card';

function SignalRow({
  icon,
  tone,
  text,
  hint,
}: {
  icon: ReactNode;
  tone: 'danger' | 'accent';
  text: string;
  hint: string;
}) {
  return (
    <li
      className={cn(
        'flex items-center gap-2.5 rounded-[13px] border px-3.5 py-3',
        tone === 'danger' ? 'border-danger/20 bg-danger-soft' : 'border-accent/25 bg-accent-soft',
      )}
    >
      <span className={cn('shrink-0', tone === 'danger' ? 'text-danger-ink' : 'text-accent-ink')}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-semibold leading-snug text-ink">{text}</span>
        <span className="block text-[12.5px] text-muted">{hint}</span>
      </span>
      <CaretRight size={14} aria-hidden="true" className="shrink-0 text-muted" />
    </li>
  );
}

/**
 * "Traži pažnju" (v3) — actionable signals from real data (no invented
 * urgency); the same list will later carry platform notifications.
 */
export function AttentionCard({ signals }: { signals: AttentionSignalResponse[] }) {
  const { t, i18n } = useTranslation('venue');
  const pct = (value: number) =>
    new Intl.NumberFormat(localeTag(i18n.language), {
      style: 'percent',
      maximumFractionDigits: 0,
    }).format(value);

  return (
    <Card className="zc rounded-[18px] border-border-strong p-5">
      <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-ink">
        <Bell size={17} aria-hidden="true" className="text-danger-ink" />
        {t('overview.attentionTitle')}
        {signals.length > 0 ? (
          <span className="ml-auto inline-flex min-w-6 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-xs font-bold text-white">
            {signals.length}
          </span>
        ) : null}
      </h2>
      {signals.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t('overview.attentionEmpty')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {signals.map((signal, index) => {
            switch (signal.kind) {
              case 'NO_OFFER_TODAY':
                return (
                  <SignalRow
                    key={index}
                    tone="danger"
                    icon={<Warning size={17} aria-hidden="true" />}
                    text={t('overview.attNoOffer', { count: signal.value ?? 0 })}
                    hint={t('overview.attNoOfferHint')}
                  />
                );
              case 'HIGH_NO_SHOW':
                return (
                  <SignalRow
                    key={index}
                    tone="danger"
                    icon={<Flag size={17} aria-hidden="true" />}
                    text={t('overview.attHighNoShow', {
                      name: signal.venueName ?? '',
                      rate: pct(signal.value ?? 0),
                    })}
                    hint={t('overview.attHighNoShowHint')}
                  />
                );
              case 'SOLD_OUT_TODAY':
                return (
                  <SignalRow
                    key={index}
                    tone="accent"
                    icon={<TrendUp size={17} aria-hidden="true" />}
                    text={t('overview.attSoldOut', { name: signal.venueName ?? '' })}
                    hint={t('overview.attSoldOutHint')}
                  />
                );
              default: {
                const exhaustive: never = signal.kind;
                throw new Error(String(exhaustive));
              }
            }
          })}
        </ul>
      )}
    </Card>
  );
}
