import type { OverviewResponse } from '@so/contracts';
import { cn } from '../../../lib/cn';
import { useTranslation } from 'react-i18next';
import { localeTag } from '../../../lib/format';
import { rangeDays } from '../../../lib/overview';

/**
 * "↑12% vs prethodnih 12 dana (1.107)" — every percent on the page names the
 * window it is compared against; a bare percent hangs in the air.
 */
export function DeltaCaption({
  delta,
  previousValue,
  window,
  goodWhenUp,
  language,
}: {
  delta: number | null;
  previousValue: string;
  window: OverviewResponse['window'];
  goodWhenUp: boolean;
  language: string;
}) {
  const { t } = useTranslation('venue');
  if (delta === null) return null;

  const days = rangeDays(window.prevStart, window.prevEnd);
  const compare =
    days === 1
      ? t('overview.vsPrevDay', { value: previousValue })
      : t('overview.vsPrevDays', { days, value: previousValue });

  if (delta === 0) {
    return <p className="text-xs text-muted">{compare}</p>;
  }

  const up = delta > 0;
  const good = up === goodWhenUp;
  const pct = new Intl.NumberFormat(localeTag(language), {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(Math.abs(delta));

  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[13px] font-bold',
          good ? 'bg-success-soft text-success-ink' : 'bg-danger-soft text-danger-ink',
        )}
      >
        <span aria-hidden="true">{up ? '↑' : '↓'}</span>
        {pct}
      </span>
      {compare}
    </p>
  );
}
