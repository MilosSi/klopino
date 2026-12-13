import type { ChainPerformanceResponse, VenuePerformanceRow } from '@so/contracts';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useVenuePerformanceTrend } from '../../../lib/chain-performance';
import { formatPercent, formatPrice } from '../../../lib/format';
import type { DateRange } from '../../../lib/overview';
import { Dialog } from '../../../ui/dialog';
import { DeltaCaption } from '../overview/delta-caption';

function Sparkline({
  trend,
  label,
}: {
  trend: readonly { date: string; sold: number }[];
  label: string;
}) {
  const max = Math.max(...trend.map((day) => day.sold), 0);
  const width = 320;
  const height = 64;
  const step = width / trend.length;
  const barWidth = Math.max(2, step - 2);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block w-full">
      {trend.map((day, index) => {
        const barHeight = Math.max(1.5, (day.sold / max) * (height - 4));
        return (
          <rect
            key={day.date}
            x={index * step + (step - barWidth) / 2}
            y={height - barHeight}
            width={barWidth}
            height={barHeight}
            rx={1.5}
            className="fill-primary"
            opacity={0.85}
          />
        );
      })}
    </svg>
  );
}

function Stat({
  label,
  value,
  sub,
  caption,
}: {
  label: string;
  value: string;
  sub?: string;
  caption?: ReactNode;
}) {
  return (
    <div className="rounded-[11px] border border-border bg-bg px-3 py-2">
      <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">{label}</p>
      <p className="text-lg font-bold text-ink tabular-nums">{value}</p>
      {sub ? <p className="text-[11.5px] text-muted">{sub}</p> : null}
      {caption ? <div className="mt-1">{caption}</div> : null}
    </div>
  );
}

/**
 * Venue detail: benchmark vs the chain average, deltas vs the previous
 * window, a lazy sparkline, and the CTA into the existing Pregled.
 */
export function VenueDetailDialog({
  venue,
  chainId,
  periodWindow,
  range,
  language,
  onClose,
}: {
  venue: VenuePerformanceRow | null;
  chainId: string | null;
  periodWindow: ChainPerformanceResponse['window'] | null;
  range: DateRange;
  language: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('venue');
  const detail = useVenuePerformanceTrend(
    venue === null ? null : chainId,
    venue?.venueId ?? null,
    range.from,
    range.to,
  );
  const hasTrendData = detail.data !== undefined && detail.data.trend.some((day) => day.sold > 0);

  return (
    <Dialog
      open={venue !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={venue?.name ?? ''}
      size="lg"
    >
      {venue !== null && periodWindow !== null ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat
              label={t('performance.detail.revenue')}
              value={formatPrice(venue.revenue, language)}
              caption={
                <DeltaCaption
                  delta={venue.deltas.revenue}
                  previousValue={formatPrice(venue.previous.revenue, language)}
                  window={periodWindow}
                  goodWhenUp
                  language={language}
                />
              }
            />
            <Stat
              label={t('performance.detail.sold')}
              value={String(venue.sold)}
              sub={t('performance.ofPublished', { published: venue.published })}
              caption={
                <DeltaCaption
                  delta={venue.deltas.sold}
                  previousValue={String(venue.previous.sold)}
                  window={periodWindow}
                  goodWhenUp
                  language={language}
                />
              }
            />
            <Stat
              label={t('performance.detail.sellThrough')}
              value={
                venue.sellThroughRate === null
                  ? '—'
                  : formatPercent(venue.sellThroughRate, language)
              }
              sub={
                venue.diffFromChainPp === null
                  ? t('performance.noBenchmark')
                  : venue.diffFromChainPp >= 0
                    ? t('performance.detail.vsChainAbove', {
                        pp: Math.round(Math.abs(venue.diffFromChainPp) * 100),
                      })
                    : t('performance.detail.vsChainBelow', {
                        pp: Math.round(Math.abs(venue.diffFromChainPp) * 100),
                      })
              }
            />
            <Stat
              label={t('performance.detail.noShow')}
              value={venue.noShowRate === null ? '—' : formatPercent(venue.noShowRate, language)}
            />
          </div>

          <div>
            <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
              {t('performance.detail.trendTitle')}
            </p>
            {detail.isError ? (
              <p className="text-sm text-muted">{t('errors.loadFailed')}</p>
            ) : detail.data ? (
              hasTrendData ? (
                <Sparkline trend={detail.data.trend} label={t('performance.detail.trendTitle')} />
              ) : (
                <p className="text-sm text-muted">{t('performance.chartEmpty')}</p>
              )
            ) : (
              <div className="h-16 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
            )}
          </div>

          <Link
            to={`/venue?venueId=${venue.venueId}`}
            className="inline-flex h-9 items-center rounded-md border border-border-strong bg-surface px-3 text-sm font-semibold text-ink transition-colors hover:bg-surface-2"
          >
            {t('performance.detail.openInOverview')}
          </Link>
        </div>
      ) : null}
    </Dialog>
  );
}
