import type { AdminVenueMetrics } from '@so/contracts';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useAdminDisputeBadge, useAdminMetrics } from '../../lib/admin-overview';
import { cn } from '../../lib/cn';
import { EM_DASH, formatNumber, formatPercentFixed, localeTag } from '../../lib/format';
import { paginate } from '../../lib/paginate';
import { Badge } from '../../ui/badge';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { DisputesIcon, FlagIcon, PlusIcon, VenuesIcon, WarnTriangleIcon } from './icons';
import { PageHeading } from './page-heading';

const PAGE_SIZE = 12;

/** Status pill semantics (soft bg + ink text). */
const STATUS_TONE: Record<
  AdminVenueMetrics['status'],
  'success' | 'warning' | 'accent' | 'danger'
> = {
  ACTIVE: 'success',
  SUSPENDED: 'warning',
  ONBOARDING: 'accent',
  TERMINATED: 'danger',
};

function StatCard({
  label,
  value,
  sub,
  danger,
}: {
  label: string;
  value: string;
  sub: string;
  danger?: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-[18px] border bg-surface px-5 py-[18px]',
        danger ? 'border-danger' : 'border-border',
      )}
    >
      <div className="flex items-center justify-between gap-2.5">
        <p
          className={cn(
            'font-mono text-[10.5px] uppercase tracking-[0.09em]',
            danger ? 'text-danger-ink' : 'text-muted',
          )}
        >
          {label}
        </p>
        {danger ? <FlagIcon size={16} className="text-danger" /> : null}
      </div>
      <p
        className={cn(
          'mt-2.5 font-display text-[40px] font-bold leading-none tabular-nums',
          danger ? 'text-danger-ink' : 'text-ink',
        )}
      >
        {value}
      </p>
      <p className="mt-[9px] text-[13px] text-muted tabular-nums">{sub}</p>
    </div>
  );
}

/** Primary CTA in the button anatomy (fill, radius 12, count pill). */
function PrimaryLink({ to, icon, children }: { to: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-[9px] rounded-xl bg-primary-strong px-[17px] py-[11px] text-[14.5px] font-bold text-on-primary"
    >
      {icon}
      {children}
    </Link>
  );
}

/**
 * Pregled — the anti-fraud board: per-venue no-show rate vs the
 * network (>25% red), dispute outcomes (the proven-false counter is the
 * contractual clock to raskid), the admin-only reliability score and the raw
 * rating average. Numbers rank suspicion; humans decide. Visuals follow the
 * admin design verbatim.
 */
export function AdminOverviewPage() {
  const { t, i18n } = useTranslation('admin');
  const tag = localeTag(i18n.language);
  const metrics = useAdminMetrics();
  const disputes = useAdminDisputeBadge();
  const openDisputes = disputes.data?.openCount ?? 0;
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'rate', desc: true });
  const [page, setPage] = useState(1);

  const sorted = useMemo(() => {
    const data = metrics.data?.venues ?? [];
    const value = (row: AdminVenueMetrics): number | string => {
      switch (sort.key) {
        case 'venue':
          return row.name;
        case 'status':
          return row.status;
        case 'sold':
          return row.soldTotal;
        case 'proven':
          return row.disputesProvenFalse;
        case 'score':
          return row.reliabilityScore ?? -1;
        case 'rating':
          return row.rating?.avg ?? -1;
        case 'rate':
        default:
          return row.noShowRate ?? -1;
      }
    };
    return [...data].sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      const diff =
        typeof av === 'string' || typeof bv === 'string'
          ? String(av).localeCompare(String(bv), tag)
          : av - bv;
      return sort.desc ? -diff : diff;
    });
  }, [metrics.data, sort, tag]);

  const { rows: pageRows, pageCount } = paginate(sorted, page, PAGE_SIZE);
  const total = sorted.length;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);

  const columns: DataTableColumn<AdminVenueMetrics>[] = [
    {
      key: 'venue',
      label: t('overview.colVenue'),
      sortable: true,
      render: (row) => (
        <div className={cn('flex min-w-0 items-center gap-[9px]', !row.redFlag && 'pl-6')}>
          {row.redFlag ? (
            <FlagIcon size={15} className="shrink-0 text-danger" label={t('overview.redFlag')} />
          ) : null}
          <div className="min-w-0">
            <div className="font-semibold text-ink">{row.name}</div>
            <div className="mt-px text-[12.5px] text-muted">
              {row.chainName ? row.chainName : t('overview.independentVenue')}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      label: t('overview.colStatus'),
      sortable: true,
      render: (row) => (
        <Badge tone={STATUS_TONE[row.status]} className="py-[3px] font-semibold tracking-normal">
          {t(`status.${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'sold',
      label: t('overview.colSold'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) =>
        row.soldTotal === 0 && row.noShowRate === null ? (
          <span className="text-muted">{EM_DASH}</span>
        ) : (
          formatNumber(row.soldTotal, i18n.language)
        ),
    },
    {
      key: 'rate',
      label: t('overview.colRate'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) =>
        row.noShowRate === null ? (
          <span className="text-muted">{EM_DASH}</span>
        ) : (
          <span className={cn('tabular-nums', row.redFlag && 'font-bold text-danger-ink')}>
            {formatPercentFixed(row.noShowRate, i18n.language)}{' '}
            <span className={cn('text-muted', row.redFlag && 'font-medium')}>
              ({formatNumber(row.noShowCount, i18n.language)})
            </span>
          </span>
        ),
    },
    {
      key: 'proven',
      label: t('overview.colProven'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => {
        if (row.disputesProvenFalse === 0 && row.disputesOpen === 0) {
          return <span className="text-muted">{EM_DASH}</span>;
        }
        return (
          <span>
            {row.disputesProvenFalse > 0 ? (
              <span className="font-bold text-danger-ink">
                {formatNumber(row.disputesProvenFalse, i18n.language)}
              </span>
            ) : (
              <span className="text-muted">{EM_DASH}</span>
            )}
            {row.disputesOpen > 0 ? (
              <span className="text-muted">
                {' '}
                {`/ ${t('overview.openCount', { count: row.disputesOpen })}`}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: 'score',
      label: t('overview.colScore'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) =>
        row.reliabilityScore === null ? (
          <span className="text-muted">{EM_DASH}</span>
        ) : (
          <span className="font-semibold">
            {new Intl.NumberFormat(tag, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(row.reliabilityScore)}
          </span>
        ),
    },
    {
      key: 'rating',
      label: t('overview.colRating'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) =>
        row.rating === null ? (
          <span className="text-muted">{EM_DASH}</span>
        ) : (
          <span>
            <span className="text-accent-ink">★</span>{' '}
            {new Intl.NumberFormat(tag, {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            }).format(row.rating.avg)}{' '}
            <span className="text-muted">({formatNumber(row.rating.count, i18n.language)})</span>
          </span>
        ),
    },
  ];

  const header = (
    <div className="flex items-end justify-between gap-5">
      <PageHeading title={t('overview.title')} subtitle={t('overview.subtitle')} />
      <PrimaryLink to="/admin/disputes" icon={<DisputesIcon size={17} strokeWidth={2} />}>
        {t('overview.openDisputes')}
        {openDisputes > 0 ? (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white/[0.22] px-1.5 text-xs font-bold tabular-nums">
            {openDisputes}
          </span>
        ) : null}
      </PrimaryLink>
    </div>
  );

  if (metrics.isPending) {
    return (
      <>
        {header}
        <p className="text-muted">{t('shell.loading')}</p>
      </>
    );
  }
  if (metrics.isError || !metrics.data) {
    return (
      <>
        {header}
        <p role="alert" className="text-danger-ink">
          {t('overview.error')}
        </p>
      </>
    );
  }

  const { venues, redFlagCount, networkNoShowRate } = metrics.data;

  if (venues.length === 0) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center rounded-[20px] border border-border-strong bg-surface px-10 py-14 text-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl border border-border bg-bg text-muted">
            <VenuesIcon size={24} strokeWidth={1.8} />
          </div>
          <h2 className="mt-[18px] font-display text-xl font-semibold text-ink">
            {t('overview.emptyTitle')}
          </h2>
          <p className="mb-5 mt-2 max-w-[400px] text-[14.5px] leading-normal text-muted">
            {t('overview.emptyBody')}
          </p>
          <PrimaryLink to="/admin/venues" icon={<PlusIcon />}>
            {t('overview.emptyCta')}
          </PrimaryLink>
        </div>
      </>
    );
  }

  const noShowTotal = venues.reduce((sum, row) => sum + row.noShowCount, 0);
  const soldTotal = venues.reduce((sum, row) => sum + row.soldTotal, 0);
  const byStatus = (status: AdminVenueMetrics['status']) =>
    venues.filter((row) => row.status === status).length;
  const statusParts = [
    { count: byStatus('ACTIVE'), key: 'overview.venuesActive' },
    { count: byStatus('ONBOARDING'), key: 'overview.venuesOnboarding' },
    { count: byStatus('SUSPENDED'), key: 'overview.venuesSuspended' },
  ]
    .filter((part) => part.count > 0)
    .map((part) => t(part.key, { count: part.count }))
    .join(' · ');
  // Small red-flag counts read as words in the banner.
  const countLabel =
    redFlagCount >= 1 && redFlagCount <= 4
      ? t(`overview.numWord.${redFlagCount}`)
      : formatNumber(redFlagCount, i18n.language);

  return (
    <>
      {header}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label={t('overview.statNetworkRate')}
          value={formatPercentFixed(networkNoShowRate, i18n.language)}
          sub={t('overview.statNetworkRateSub', {
            noShow: formatNumber(noShowTotal, i18n.language),
            sold: formatNumber(soldTotal, i18n.language),
          })}
        />
        <StatCard
          label={t('overview.statVenues')}
          value={formatNumber(venues.length, i18n.language)}
          sub={statusParts}
        />
        <StatCard
          label={t('overview.statRedFlags')}
          value={formatNumber(redFlagCount, i18n.language)}
          sub={t('overview.statRedFlagsSub')}
          danger={redFlagCount > 0}
        />
      </div>

      {redFlagCount > 0 ? (
        <div className="flex items-start gap-3.5 rounded-2xl border border-danger bg-danger-soft px-5 py-4">
          <WarnTriangleIcon className="mt-px shrink-0 text-danger-ink" />
          <div className="min-w-0">
            <p className="text-[14.5px] font-bold text-danger-ink">
              {t('overview.bannerTitle', { count: redFlagCount, countLabel })}
            </p>
            <p className="mt-1 text-[13.5px] leading-normal text-danger-ink opacity-[0.85]">
              {t('overview.bannerBody')}{' '}
              <Link to="/admin/disputes" className="text-primary-strong hover:text-primary-text">
                {t('overview.bannerLink')}
              </Link>
            </p>
          </div>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
        <div className="flex items-center justify-between gap-4 px-[22px] pb-3.5 pt-[18px]">
          <span className="font-display text-[17px] font-semibold text-ink">
            {t('overview.tableTitle')}
          </span>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
            {t('overview.tableCount', { count: venues.length })}
          </span>
        </div>
        <DataTable<AdminVenueMetrics>
          columns={columns}
          rows={pageRows}
          rowKey={(row) => row.venueId}
          emptyText={t('overview.emptyTitle')}
          cellPadding="px-[22px] py-[13px]"
          headerCellPadding="px-[22px] py-[11px]"
          headerRowClassName="border-y border-border text-[10px]"
          sort={{
            key: sort.key,
            desc: sort.desc,
            onChange: (key) => {
              setPage(1);
              setSort((prev) =>
                prev.key === key ? { key, desc: !prev.desc } : { key, desc: true },
              );
            },
          }}
          pagination={{
            variant: 'numbered',
            page,
            pageCount,
            onPageChange: setPage,
            rangeLabel: t('overview.rangeLabel', { from, to, total, pageSize: PAGE_SIZE }),
            pageLabel: t('overview.rangeLabel', { from, to, total, pageSize: PAGE_SIZE }),
            prevText: t('overview.prevAria'),
            nextText: t('overview.nextAria'),
            prevAriaLabel: t('overview.prevAria'),
            nextAriaLabel: t('overview.nextAria'),
          }}
        />
      </section>
    </>
  );
}
