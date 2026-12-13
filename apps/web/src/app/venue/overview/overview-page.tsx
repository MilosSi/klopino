import {
  Bag,
  CheckCircle,
  CreditCard,
  Leaf,
  Storefront,
  WarningCircle,
} from '@phosphor-icons/react';
import type { OverviewResponse } from '@so/contracts';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { ApiError } from '../../../lib/api-client';
import { cn } from '../../../lib/cn';
import {
  CURRENCY_UNIT,
  formatDate,
  formatPercent,
  formatPrice,
  localeTag,
} from '../../../lib/format';
import { presetRange, useOverview, type DateRange } from '../../../lib/overview';
import { Badge } from '../../../ui/badge';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { Combobox } from '../../../ui/combobox';
import { DataTable, type DataTableColumn } from '../../../ui/table';
import { useNow } from '../use-now';
import type { VenueShellContext } from '../venue-shell';
import { AttentionCard } from './attention-card';
import { DeltaCaption } from './delta-caption';
import { HeroRevenue } from './hero-revenue';
import { PeriodControl } from './period-control';
import { QuickActions } from './quick-actions';
import { TrendChart } from './trend-chart';
import { WeekdayChart } from './weekday-chart';

function formatRange(start: string, end: string, language: string): string {
  const fmt = new Intl.DateTimeFormat(localeTag(language), { day: 'numeric', month: 'numeric' });
  const from = fmt.format(new Date(`${start}T00:00:00`));
  const to = fmt.format(new Date(`${end}T00:00:00`));
  return start === end ? from : `${from} – ${to}`;
}

/** 2024-01-01 is a Monday — locale weekday initials, Monday-first. */
function weekdayName(index: number, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), { weekday: 'short' }).format(
    new Date(Date.UTC(2024, 0, 1 + index)),
  );
}

function MicroLabel({ children }: { children: ReactNode }) {
  return <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">{children}</p>;
}

function IconBadge({
  tone,
  children,
}: {
  tone: 'brand' | 'success' | 'danger';
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px]',
        tone === 'brand' && 'bg-primary/10 text-primary-text',
        tone === 'success' && 'bg-success/15 text-success-ink',
        tone === 'danger' && 'bg-danger/10 text-danger-ink',
      )}
    >
      {children}
    </span>
  );
}

function ProgressBar({ share, tone }: { share: number; tone: 'brand' | 'success' | 'danger' }) {
  const width = `${Math.min(100, Math.max(0, share * 100))}%`;
  return (
    <span
      aria-hidden="true"
      className="block h-[7px] w-full overflow-hidden rounded-full bg-border"
    >
      <span
        className={cn(
          'block h-full rounded-full',
          tone === 'success' && 'bg-success',
          tone === 'danger' && 'bg-danger',
        )}
        style={
          tone === 'brand'
            ? {
                width,
                background: 'linear-gradient(90deg, var(--color-primary), var(--color-accent))',
              }
            : { width }
        }
      />
    </span>
  );
}

function VenuesTodayTable({
  rows,
  onPick,
}: {
  rows: OverviewResponse['venuesToday'];
  onPick: (venueId: string) => void;
}) {
  const { t } = useTranslation('venue');
  type Row = OverviewResponse['venuesToday'][number];

  const num = (row: Row, value: number, emphasis?: 'success' | 'danger') => (
    <span
      className={cn(
        'text-base tabular-nums',
        row.published === 0
          ? 'text-muted'
          : emphasis === 'success' && value > 0
            ? 'font-bold text-success-ink'
            : emphasis === 'danger' && value > 0
              ? 'font-bold text-danger-ink'
              : 'text-ink',
      )}
    >
      {value}
    </span>
  );

  const columns: DataTableColumn<Row>[] = [
    {
      key: 'venue',
      label: t('overview.col.venue'),
      render: (row) => {
        const idle = row.published === 0;
        return (
          <button
            type="button"
            onClick={() => onPick(row.venueId)}
            className="flex min-w-0 items-center gap-2.5 text-left transition-colors hover:text-primary-text"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-[9px] w-[9px] shrink-0 rounded-full',
                idle ? 'animate-zpulse bg-warning' : 'bg-success',
              )}
            />
            <span className="truncate text-[15px] font-semibold text-ink">{row.name}</span>
            {idle ? (
              <span className="shrink-0 rounded-full bg-danger-soft px-2 py-0.5 text-[11.5px] font-semibold text-danger-ink">
                {t('overview.noOfferPill')}
              </span>
            ) : null}
          </button>
        );
      },
    },
    {
      key: 'published',
      label: t('overview.col.published'),
      align: 'right',
      render: (row) => num(row, row.published),
    },
    {
      key: 'reserved',
      label: t('overview.col.reserved'),
      align: 'right',
      render: (row) => num(row, row.reserved),
    },
    {
      key: 'collected',
      label: t('overview.col.collected'),
      align: 'right',
      render: (row) => num(row, row.collected, 'success'),
    },
    {
      key: 'noShow',
      label: t('overview.col.noShow'),
      align: 'right',
      render: (row) => num(row, row.noShow, 'danger'),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={[...rows]}
      rowKey={(row) => row.venueId}
      emptyText={t('overview.tableEmpty')}
    />
  );
}

/** "Pregled poslovanja" v3 — full-width bento layout. */
export function OverviewPage() {
  const { t, i18n } = useTranslation('venue');
  const { venues, me, activeVenueId } = useOutletContext<VenueShellContext>();
  const [searchParams] = useSearchParams();
  // Deep link from Performanse: /venue?venueId=… lands with the venue preselected.
  // Validated against the venues list — a stale/foreign id must never render a
  // blank Combobox label.
  const [venueFilter, setVenueFilter] = useState<string | null>(() => {
    const fromUrl = searchParams.get('venueId');
    return fromUrl !== null && venues.some((venue) => venue.id === fromUrl) ? fromUrl : null;
  });
  const [range, setRange] = useState<DateRange>(() => presetRange('month'));
  const overview = useOverview(venueFilter, range.from, range.to);
  const venueFilterId = useId();

  const language = i18n.language;
  const data = overview.data;

  // The „Probni period do {datum}" pill names ONE venue's trial
  // honestly: the filtered venue, or the only venue; the multi-venue „Svi
  // lokali" view shows nothing (an aggregate pill would have to lie).
  const now = useNow(false);
  const scopedVenue =
    venueFilter !== null
      ? (venues.find((venue) => venue.id === venueFilter) ?? null)
      : venues.length === 1
        ? (venues[0] ?? null)
        : null;
  const trialEndsAt =
    scopedVenue !== null &&
    scopedVenue.trialEndsAt !== null &&
    scopedVenue.trialEndsAt.getTime() > now.getTime()
      ? scopedVenue.trialEndsAt
      : null;
  const rangeLabel = formatRange(range.from, range.to, language);
  const peakIndex = data ? data.weekdayAverages.indexOf(Math.max(...data.weekdayAverages)) : -1;
  const co2Line =
    data && data.co2eSavedKg >= 1000
      ? t('overview.missionCo2Tons', {
          t: new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: 1 }).format(
            data.co2eSavedKg / 1000,
          ),
        })
      : data
        ? t('overview.missionCo2', {
            kg: new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: 1 }).format(
              data.co2eSavedKg,
            ),
          })
        : null;

  return (
    <div className="space-y-[18px]">
      {/* Page header */}
      <div className="flex flex-wrap items-end justify-between gap-[18px]">
        <div>
          <h1 className="font-display text-[34px] font-semibold tracking-tight text-ink">
            {t('overview.title')}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[15px] text-muted">
            {me?.chainName ? (
              <>
                <span className="font-semibold text-ink">{me.chainName}</span>
                <span aria-hidden="true" className="h-1 w-1 rounded-full bg-border-strong" />
              </>
            ) : null}
            <span>{t('overview.venueCount', { count: venues.length })}</span>
            {trialEndsAt !== null ? (
              <>
                <span aria-hidden="true" className="h-1 w-1 rounded-full bg-border-strong" />
                <Badge tone="info" className="py-[3px] font-semibold tracking-normal">
                  {t('overview.trialUntil', { date: formatDate(trialEndsAt, language) })}
                </Badge>
              </>
            ) : null}
            {data ? (
              <>
                <span aria-hidden="true" className="h-1 w-1 rounded-full bg-border-strong" />
                <span className="tabular-nums">
                  {t('overview.windowNote', {
                    current: formatRange(data.window.start, data.window.end, language),
                    previous: formatRange(data.window.prevStart, data.window.prevEnd, language),
                  })}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex w-full flex-col items-stretch gap-2.5 lg:w-auto lg:items-end">
          <Combobox
            id={venueFilterId}
            value={venueFilter ?? '__all'}
            onValueChange={(next) => setVenueFilter(next === '__all' ? null : next)}
            ariaLabel={t('overview.venueFilterLabel')}
            searchPlaceholder={t('overview.searchVenues')}
            emptyText={t('overview.noResults')}
            className="min-w-56 w-full lg:w-auto"
            options={[
              { value: '__all', label: t('overview.allVenues') },
              ...venues.map((venue) => ({ value: venue.id, label: venue.name })),
            ]}
          />
          <PeriodControl range={range} onChange={setRange} />
        </div>
      </div>

      {overview.isError ? (
        <Card>
          <p className="text-sm font-medium text-ink">{t('errors.loadFailed')}</p>
          {overview.error instanceof ApiError && overview.error.requestId ? (
            <p className="mt-1 text-xs text-muted">
              {t('errors.requestId', { id: overview.error.requestId })}
            </p>
          ) : null}
          <Button variant="secondary" className="mt-3" onClick={() => void overview.refetch()}>
            {t('a11y.retry')}
          </Button>
        </Card>
      ) : (
        <>
          {/* Hero row */}
          <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-[minmax(0,1.72fr)_minmax(0,1fr)]">
            <div className="animate-rise">
              <HeroRevenue data={data} language={language} rangeLabel={rangeLabel} />
            </div>
            <div className="animate-rise flex flex-col gap-4" style={{ animationDelay: '60ms' }}>
              {/* Prodato kesa */}
              <Card className="zc rounded-[18px] p-5">
                <div className="flex items-start justify-between gap-2">
                  <MicroLabel>{t('overview.kpi.bagsSold')}</MicroLabel>
                  <IconBadge tone="brand">
                    <Bag size={17} aria-hidden="true" />
                  </IconBadge>
                </div>
                <p className="flex items-baseline gap-2">
                  <span className="font-display text-[38px] font-bold leading-tight text-ink tabular-nums">
                    {data ? data.bagsSold : '—'}
                  </span>
                  {data ? (
                    <span className="text-[13px] text-muted">
                      {t('overview.ofPublished', { published: data.bagsPublished })}
                    </span>
                  ) : null}
                </p>
                {data?.sellThroughRate != null ? (
                  <div className="mt-2 flex items-center gap-2.5">
                    <ProgressBar share={data.sellThroughRate} tone="brand" />
                    <span className="shrink-0 text-xs font-semibold text-ink tabular-nums">
                      {formatPercent(data.sellThroughRate, language)}
                    </span>
                  </div>
                ) : null}
                {data ? (
                  <div className="mt-2.5">
                    <DeltaCaption
                      delta={data.deltas.bagsSold}
                      previousValue={String(data.previous.bagsSold)}
                      window={data.window}
                      goodWhenUp
                      language={language}
                    />
                  </div>
                ) : null}
              </Card>

              {/* Rates pair */}
              <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                <Card className="zc rounded-[18px] p-5">
                  <div className="flex items-start justify-between gap-2">
                    <MicroLabel>{t('overview.kpi.pickupRate')}</MicroLabel>
                    <IconBadge tone="success">
                      <CheckCircle size={17} aria-hidden="true" />
                    </IconBadge>
                  </div>
                  <p className="font-display text-[32px] font-bold leading-tight text-success-ink tabular-nums">
                    {data?.pickupRate != null ? formatPercent(data.pickupRate, language) : '—'}
                  </p>
                  {data?.pickupRate != null ? (
                    <div className="mt-2">
                      <ProgressBar share={data.pickupRate} tone="success" />
                    </div>
                  ) : null}
                  {data ? (
                    <div className="mt-2.5">
                      <DeltaCaption
                        delta={data.deltas.pickupRate}
                        previousValue={
                          data.previous.pickupRate != null
                            ? formatPercent(data.previous.pickupRate, language)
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
                    <MicroLabel>{t('overview.kpi.noShowRate')}</MicroLabel>
                    <IconBadge tone="danger">
                      <WarningCircle size={17} aria-hidden="true" />
                    </IconBadge>
                  </div>
                  <p className="font-display text-[32px] font-bold leading-tight text-danger-ink tabular-nums">
                    {data?.noShowRate != null ? formatPercent(data.noShowRate, language) : '—'}
                  </p>
                  {data?.noShowRate != null ? (
                    <div className="mt-2">
                      <ProgressBar share={data.noShowRate} tone="danger" />
                    </div>
                  ) : null}
                  {data ? (
                    <div className="mt-2.5">
                      <DeltaCaption
                        delta={data.deltas.noShowRate}
                        previousValue={
                          data.previous.noShowRate != null
                            ? formatPercent(data.previous.noShowRate, language)
                            : '—'
                        }
                        window={data.window}
                        goodWhenUp={false}
                        language={language}
                      />
                    </div>
                  ) : null}
                </Card>
              </div>
            </div>
          </div>

          {/* Quick actions bar */}
          {me ? (
            <QuickActions
              venues={venues}
              actorRole={me.role}
              selectedVenueId={venueFilter ?? activeVenueId}
            />
          ) : null}

          {/* Charts + side row */}
          <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
            <div className="animate-rise space-y-[18px]" style={{ animationDelay: '120ms' }}>
              <Card className="zc zc-lg rounded-[20px] p-6 pb-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-ink">
                      {t('overview.chartTitle')}
                    </h2>
                    <p className="text-[12.5px] text-muted tabular-nums">{rangeLabel}</p>
                  </div>
                  {data ? (
                    <p className="text-[12.5px] text-muted">
                      {t('overview.total')}{' '}
                      <span className="font-bold text-ink tabular-nums">{data.bagsSold}</span>
                    </p>
                  ) : null}
                </div>
                {data ? (
                  range.from === range.to ? (
                    <p className="mt-3 pb-2 text-sm text-muted tabular-nums">
                      {data.bagsSold} {t('overview.bagsUnit')} ·{' '}
                      {formatPrice(data.revenue, language)}
                    </p>
                  ) : (
                    <TrendChart
                      trend={data.trend.map((day) => ({ date: day.date, value: day.bagsSold }))}
                      ariaLabel={t('overview.chartTitle')}
                      emptyText={t('overview.chartEmpty')}
                      tooltip={(item) => `${item.value} ${t('overview.bagsUnit')}`}
                    />
                  )
                ) : (
                  <div className="mt-3 h-36 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
                )}
              </Card>

              <Card className="zc zc-lg rounded-[20px] p-6 pb-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-ink">
                      {t('overview.weekdayTitle')}
                    </h2>
                    <p className="text-[12.5px] text-muted">{t('overview.weekdaySub')}</p>
                  </div>
                  {data && peakIndex >= 0 ? (
                    <p className="text-[12.5px] text-muted">
                      {t('overview.peak')}{' '}
                      <span className="font-bold text-ink">{weekdayName(peakIndex, language)}</span>
                    </p>
                  ) : null}
                </div>
                {data ? (
                  <WeekdayChart averages={data.weekdayAverages} />
                ) : (
                  <div className="mt-3 h-24 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
                )}
              </Card>
            </div>

            <div className="animate-rise flex flex-col gap-4" style={{ animationDelay: '180ms' }}>
              <AttentionCard signals={data?.attention ?? []} />

              {/* Mission — the one honey/savings highlight on the page. */}
              <div
                className="zc rounded-[18px] border border-accent/30 p-5"
                style={{
                  background:
                    'linear-gradient(155deg, var(--color-accent-soft-bg), color-mix(in srgb, var(--color-accent-soft-bg) 82%, var(--color-accent) 18%))',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-accent-ink">
                    {t('overview.missionTitle')}
                  </p>
                  <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] bg-accent-ink/15 text-accent-ink">
                    <Leaf size={17} aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-1 flex items-baseline gap-2">
                  <span className="font-display text-[46px] font-bold leading-none text-accent-ink tabular-nums">
                    {data ? data.bagsSold : '—'}
                  </span>
                  <span className="text-[13.5px] font-semibold text-accent-ink">
                    {t('overview.mealsUnit')}
                  </span>
                </p>
                {co2Line ? (
                  <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-success/15 px-2.5 py-1 text-[13px] font-semibold text-success-ink">
                    <Leaf size={13} aria-hidden="true" />
                    {co2Line}
                  </p>
                ) : null}
              </div>

              {/* The fee card links where the money story continues: Izveštaji. */}
              <Link
                to="/venue/reports/finance"
                className="zc block rounded-[18px] border border-border bg-surface p-5 shadow-sm transition-colors hover:border-primary-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-strong"
              >
                <div className="flex items-start justify-between gap-2">
                  <MicroLabel>{t('overview.feeTitle')}</MicroLabel>
                  <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] bg-surface-2 text-muted">
                    <CreditCard size={17} aria-hidden="true" />
                  </span>
                </div>
                <p className="flex items-baseline gap-1.5">
                  <span className="font-display text-4xl font-bold leading-tight text-ink tabular-nums">
                    {data
                      ? new Intl.NumberFormat(localeTag(language), {
                          maximumFractionDigits: 0,
                        }).format(data.platformFeeMonth.total)
                      : '—'}
                  </span>
                  <span className="text-base font-semibold text-muted">{CURRENCY_UNIT}</span>
                </p>
                {data ? (
                  <div className="mt-3 flex gap-2">
                    <span className="flex-1 rounded-[11px] border border-border bg-bg px-3 py-2">
                      <span className="block text-sm font-bold text-ink tabular-nums">
                        {formatPrice(data.platformFeeMonth.bagFees, language)}
                      </span>
                      <span className="block text-[11.5px] text-muted">
                        {t('overview.feeBags')}
                      </span>
                    </span>
                    <span className="flex-1 rounded-[11px] border border-border bg-bg px-3 py-2">
                      <span className="block text-sm font-bold text-ink tabular-nums">
                        {formatPrice(data.platformFeeMonth.monthlyFees, language)}
                      </span>
                      <span className="block text-[11.5px] text-muted">
                        {t('overview.feeMonthly')}
                      </span>
                    </span>
                  </div>
                ) : null}
              </Link>
            </div>
          </div>

          {/* Lokali danas — full-width table */}
          <Card className="zc zc-lg overflow-hidden rounded-[20px] p-0">
            <div className="flex items-baseline justify-between gap-3 px-6 pb-4 pt-5">
              <h2 className="flex items-center gap-2 font-display text-[19px] font-semibold text-ink">
                <Storefront size={18} aria-hidden="true" className="text-primary-text" />
                {t('overview.tableTitle')}
              </h2>
              <p className="text-[12.5px] text-muted">
                {t('overview.tableMeta', { count: venues.length })}
              </p>
            </div>
            {data ? (
              <VenuesTodayTable rows={data.venuesToday} onPick={setVenueFilter} />
            ) : (
              <div className="mx-6 mb-5 h-24 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
