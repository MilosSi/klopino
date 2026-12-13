import { Bag, CurrencyCircleDollar, Percent, Storefront } from '@phosphor-icons/react';
import type { ChainPerformanceResponse, StaffMeResponse } from '@so/contracts';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useOutletContext } from 'react-router';
import { ApiError } from '../../../lib/api-client';
import { useChainPerformance } from '../../../lib/chain-performance';
import { cn } from '../../../lib/cn';
import {
  CURRENCY_UNIT,
  formatNumber,
  formatPercent,
  formatPrice,
  localeTag,
} from '../../../lib/format';
import { presetRange, type DateRange } from '../../../lib/overview';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { DeltaCaption } from '../overview/delta-caption';
import { PeriodControl } from '../overview/period-control';
import { TrendChart } from '../overview/trend-chart';
import type { VenueShellContext } from '../venue-shell';
import { PerformanceAlerts } from './performance-alerts';
import { VenueDetailDialog } from './venue-detail-dialog';
import { VenuePerformanceTable } from './venue-performance-table';

function MicroLabel({ children }: { children: ReactNode }) {
  return <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">{children}</p>;
}

function IconBadge({ tone, children }: { tone: 'brand' | 'success'; children: ReactNode }) {
  return (
    <span
      className={cn(
        'flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px]',
        tone === 'brand' && 'bg-primary/10 text-primary-text',
        tone === 'success' && 'bg-success/15 text-success-ink',
      )}
    >
      {children}
    </span>
  );
}

function KpiRow({
  data,
  language,
}: {
  data: ChainPerformanceResponse | undefined;
  language: string;
}) {
  const { t } = useTranslation('venue');
  const co2Line = data
    ? data.totals.co2eSavedKg >= 1000
      ? t('performance.co2Tons', {
          t: new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: 1 }).format(
            data.totals.co2eSavedKg / 1000,
          ),
        })
      : t('performance.co2', {
          kg: new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: 1 }).format(
            data.totals.co2eSavedKg,
          ),
        })
    : null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="zc rounded-[18px] p-5">
        <div className="flex items-start justify-between gap-2">
          <MicroLabel>{t('performance.kpi.revenue')}</MicroLabel>
          <IconBadge tone="brand">
            <CurrencyCircleDollar size={17} aria-hidden="true" />
          </IconBadge>
        </div>
        <p className="flex items-baseline gap-1.5">
          <span className="font-display text-[34px] font-bold leading-tight text-ink tabular-nums">
            {data ? formatNumber(data.totals.revenue, language) : '—'}
          </span>
          <span className="text-base font-semibold text-muted">{CURRENCY_UNIT}</span>
        </p>
        {data ? (
          <div className="mt-2.5">
            <DeltaCaption
              delta={data.totals.deltas.revenue}
              previousValue={formatPrice(data.totals.previous.revenue, language)}
              window={data.window}
              goodWhenUp
              language={language}
            />
          </div>
        ) : null}
      </Card>

      <Card className="zc rounded-[18px] p-5">
        <div className="flex items-start justify-between gap-2">
          <MicroLabel>{t('performance.kpi.sold')}</MicroLabel>
          <IconBadge tone="brand">
            <Bag size={17} aria-hidden="true" />
          </IconBadge>
        </div>
        <p className="flex items-baseline gap-2">
          <span className="font-display text-[34px] font-bold leading-tight text-ink tabular-nums">
            {data ? formatNumber(data.totals.sold, language) : '—'}
          </span>
          {data ? (
            <span className="text-[13px] text-muted">
              {t('performance.ofPublished', {
                published: formatNumber(data.totals.published, language),
              })}
            </span>
          ) : null}
        </p>
        {co2Line ? <p className="mt-1 text-xs text-success-ink">{co2Line}</p> : null}
        {data ? (
          <div className="mt-2.5">
            <DeltaCaption
              delta={data.totals.deltas.sold}
              previousValue={String(data.totals.previous.sold)}
              window={data.window}
              goodWhenUp
              language={language}
            />
          </div>
        ) : null}
      </Card>

      <Card className="zc rounded-[18px] p-5">
        <div className="flex items-start justify-between gap-2">
          <MicroLabel>{t('performance.kpi.sellThrough')}</MicroLabel>
          <IconBadge tone="brand">
            <Percent size={17} aria-hidden="true" />
          </IconBadge>
        </div>
        <p className="font-display text-[34px] font-bold leading-tight text-ink tabular-nums">
          {data?.totals.sellThroughRate != null
            ? formatPercent(data.totals.sellThroughRate, language)
            : '—'}
        </p>
        {data ? (
          <div className="mt-2.5">
            <DeltaCaption
              delta={data.totals.deltas.sellThroughPp}
              previousValue={
                data.totals.previous.sellThroughRate != null
                  ? formatPercent(data.totals.previous.sellThroughRate, language)
                  : '—'
              }
              window={data.window}
              goodWhenUp
              language={language}
            />
          </div>
        ) : null}
      </Card>

      <Card className="zc rounded-[18px] p-5">
        <div className="flex items-start justify-between gap-2">
          <MicroLabel>{t('performance.kpi.locations')}</MicroLabel>
          <IconBadge tone="brand">
            <Storefront size={17} aria-hidden="true" />
          </IconBadge>
        </div>
        <p className="flex items-baseline gap-2">
          <span className="font-display text-[34px] font-bold leading-tight text-ink tabular-nums">
            {data ? data.locations.active : '—'}
          </span>
          {data ? (
            <span className="text-[13px] text-muted">
              {t('performance.ofTotal', { total: data.locations.total })}
            </span>
          ) : null}
        </p>
      </Card>
    </div>
  );
}

/** „Performanse lanca" — CHAIN_OWNER intelligence view. */
export function PerformancePage({ me }: { me: StaffMeResponse }) {
  const { t, i18n } = useTranslation('venue');
  const [range, setRange] = useState<DateRange>(() => presetRange('30d'));
  const [detailVenueId, setDetailVenueId] = useState<string | null>(null);
  const performance = useChainPerformance(me.chainId, range.from, range.to);

  const language = i18n.language;
  const data = performance.data;
  const detailVenue = data?.venues.find((venue) => venue.venueId === detailVenueId) ?? null;
  const isEmptyChain = data !== undefined && data.locations.total === 0;

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-wrap items-end justify-between gap-[18px]">
        <div>
          <h1 className="font-display text-[34px] font-semibold tracking-tight text-ink">
            {t('performance.title')}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[15px] text-muted">
            {me.chainName ? (
              <>
                <span className="font-semibold text-ink">{me.chainName}</span>
                <span aria-hidden="true" className="h-1 w-1 rounded-full bg-border-strong" />
              </>
            ) : null}
            <span>{t('performance.subtitle')}</span>
          </p>
        </div>
        <PeriodControl range={range} onChange={setRange} />
      </div>

      {performance.isError ? (
        <Card>
          <p className="text-sm font-medium text-ink">{t('errors.loadFailed')}</p>
          {performance.error instanceof ApiError && performance.error.requestId ? (
            <p className="mt-1 text-xs text-muted">
              {t('errors.requestId', { id: performance.error.requestId })}
            </p>
          ) : null}
          <Button variant="secondary" className="mt-3" onClick={() => void performance.refetch()}>
            {t('a11y.retry')}
          </Button>
        </Card>
      ) : isEmptyChain ? (
        <Card>
          <p className="text-sm text-muted">{t('performance.emptyChain')}</p>
        </Card>
      ) : (
        <>
          <KpiRow data={data} language={language} />

          <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
            <VenuePerformanceTable
              rows={data?.venues}
              language={language}
              onPick={setDetailVenueId}
            />
            <PerformanceAlerts alerts={data?.alerts} onPick={setDetailVenueId} />
          </div>

          <Card className="zc zc-lg rounded-[20px] p-6 pb-3.5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-ink">
                {t('performance.chartTitle')}
              </h2>
              {data ? (
                <p className="text-[12.5px] text-muted">
                  {t('overview.total')}{' '}
                  <span className="font-bold text-ink tabular-nums">{data.totals.sold}</span> ·{' '}
                  {formatPrice(data.totals.revenue, language)}
                </p>
              ) : null}
            </div>
            {data ? (
              <TrendChart
                trend={data.trend.map((day) => ({
                  date: day.date,
                  value: day.sold,
                  revenue: day.revenue,
                }))}
                ariaLabel={t('performance.chartTitle')}
                emptyText={t('performance.chartEmpty')}
                tooltip={(item) => `${item.value} · ${formatPrice(item.revenue, language)}`}
              />
            ) : (
              <div className="mt-3 h-36 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
            )}
          </Card>
        </>
      )}

      <VenueDetailDialog
        venue={detailVenue}
        chainId={me.chainId}
        periodWindow={data?.window ?? null}
        range={range}
        language={language}
        onClose={() => setDetailVenueId(null)}
      />
    </div>
  );
}

/** Route wrapper: CHAIN_OWNER only — everyone else back to the landing. */
export function PerformanceRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  if (context.me.role !== 'CHAIN_OWNER') return <Navigate to="/venue" replace />;
  return <PerformancePage me={context.me} />;
}
