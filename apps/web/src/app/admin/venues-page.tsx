import type { AdminChainListItem, AdminVenueListItem } from '@so/contracts';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  useAdminChainList,
  useAdminChainOptions,
  useAdminVenueList,
  type AdminVenueStatus,
} from '../../lib/admin-chains';
import { ADMIN_LIST_PAGE_SIZE } from '../../lib/admin-shared';
import { cn } from '../../lib/cn';
import { formatBagFee } from '../../lib/bag-fee';
import {
  EM_DASH,
  formatDate,
  formatNumber,
  formatPercentFixed,
  formatPrice,
} from '../../lib/format';
import { Badge } from '../../ui/badge';
import { SelectMenu } from '../../ui/select-menu';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { useNow } from './dispute-sla';
import { ChevronRightIcon, FlagIcon, PlusIcon, SearchIcon } from './icons';
import { NewChainDialog } from './new-chain-dialog';
import { PageHeading } from './page-heading';
import { VenueLifecycleActions } from './venue-lifecycle-actions';
import { VenueTrialAction } from './venue-trial-action';

/** Status pill semantics (soft bg + ink text). */
const STATUS_TONE: Record<
  AdminVenueListItem['status'],
  'success' | 'warning' | 'accent' | 'danger'
> = {
  ACTIVE: 'success',
  SUSPENDED: 'warning',
  ONBOARDING: 'accent',
  TERMINATED: 'danger',
};

export function VenueStatusPill({ status }: { status: AdminVenueListItem['status'] }) {
  const { t } = useTranslation('admin');
  return (
    <Badge tone={STATUS_TONE[status]} className="py-[3px] font-semibold tracking-normal">
      {t(`status.${status}`)}
    </Badge>
  );
}

/** „Probni period" cell: do {datum} / istekao {datum} (muted) / —. */
function TrialCell({ trialEndsAt, language }: { trialEndsAt: Date | null; language: string }) {
  const { t } = useTranslation('admin');
  const now = useNow();
  if (trialEndsAt === null) return <span className="text-muted">{EM_DASH}</span>;
  const date = formatDate(trialEndsAt, language);
  if (trialEndsAt.getTime() > now) {
    return <span className="text-ink">{t('venues.trialCellUntil', { date })}</span>;
  }
  return <span className="text-muted">{t('venues.trialCellExpired', { date })}</span>;
}

/** Right-aligned rate cell: „26,8% (60)" — danger-bold above the 25% line. */
export function RateCell({
  rate,
  flagged,
  count,
  language,
}: {
  rate: number | null;
  /** The API's red-flag verdict for this rate (the rule lives in @so/domain). */
  flagged: boolean;
  count: number;
  language: string;
}) {
  if (rate === null) return <span className="text-muted">{EM_DASH}</span>;
  return (
    <span className={cn('tabular-nums', flagged && 'font-bold text-danger-ink')}>
      {formatPercentFixed(rate, language)}{' '}
      <span className={cn('text-muted', flagged && 'font-medium')}>
        ({formatNumber(count, language)})
      </span>
    </span>
  );
}

function FilterPill({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-[7px] rounded-full px-3.5 py-2 text-[13.5px]',
        active
          ? 'bg-primary-strong font-bold text-on-primary'
          : 'border border-border bg-surface font-semibold text-muted',
      )}
    >
      {label}
      <span className={cn('tabular-nums', active && 'opacity-80')}>{count}</span>
    </button>
  );
}

/**
 * The 360×38 search box (the old topbar pattern, moved next to the table per
 * per-page-search rule). Debounced 300ms into the URL param.
 */
function SearchBox({
  value,
  placeholder,
  onCommit,
}: {
  value: string;
  placeholder: string;
  onCommit: (next: string) => void;
}) {
  const [text, setText] = useState(value);
  // Adjust-state-during-render (react.dev pattern): when the URL param changes
  // from outside (back button, tab switch), the input follows it.
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return undefined;
    const timer = setTimeout(() => {
      onCommit(text.trim());
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [text, value, onCommit]);
  return (
    <label className="flex h-[38px] w-[360px] max-w-full items-center gap-[9px] rounded-[11px] border border-border bg-bg px-3 text-muted">
      <SearchIcon />
      <input
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
      />
    </label>
  );
}

function TabButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex items-center gap-2 px-0.5 pb-[11px] text-[15px]',
        active
          ? '-mb-px border-b-2 border-primary-strong font-bold text-ink'
          : 'font-semibold text-muted',
      )}
    >
      {label}
      {count !== null ? (
        <span className={cn('tabular-nums', active ? 'text-muted' : 'opacity-80')}>{count}</span>
      ) : null}
    </button>
  );
}

function parsePage(raw: string | null): number {
  const parsed = Number(raw ?? '1');
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

/** There is NO Raskinuti pill — TERMINATED rows appear only under „Svi". */
const VENUE_STATUS_FILTERS = ['ACTIVE', 'ONBOARDING', 'SUSPENDED'] as const;

function parseStatus(raw: string | null): AdminVenueStatus | null {
  return raw === 'ACTIVE' || raw === 'ONBOARDING' || raw === 'SUSPENDED' || raw === 'TERMINATED'
    ? raw
    : null;
}

function parseVenueSort(raw: string | null): 'name' | 'createdAt' | 'status' {
  return raw === 'createdAt' || raw === 'status' ? raw : 'name';
}

const FILTER_KEY: Record<(typeof VENUE_STATUS_FILTERS)[number], string> = {
  ACTIVE: 'venues.filterActive',
  ONBOARDING: 'venues.filterOnboarding',
  SUSPENDED: 'venues.filterSuspended',
};

/**
 * „Lokali i lanci": one page, two
 * URL-driven tabs. The server owns filtering/sort/pagination for both tables;
 * per-tab params live side by side in the URL (venues: q/status/chain/sort/
 * desc/page · chains: cq/cpage) so switching tabs loses nothing.
 */
export function AdminVenuesPage() {
  const { t, i18n } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [newChainOpen, setNewChainOpen] = useState(false);

  const tab: 'venues' | 'chains' = searchParams.get('tab') === 'chains' ? 'chains' : 'venues';
  const q = searchParams.get('q') ?? '';
  const status = parseStatus(searchParams.get('status'));
  const chainId = searchParams.get('chain');
  const sort = parseVenueSort(searchParams.get('sort'));
  const desc = searchParams.get('desc') === 'true';
  const page = parsePage(searchParams.get('page'));
  const chainQ = searchParams.get('cq') ?? '';
  const chainPage = parsePage(searchParams.get('cpage'));

  const venues = useAdminVenueList({ q, status, chainId, sort, desc, page });
  const chains = useAdminChainList({ q: chainQ, sort: 'name', page: chainPage });
  const chainOptions = useAdminChainOptions();

  const update = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const commitVenueSearch = useCallback(
    (next: string) => {
      update({ q: next.length > 0 ? next : null, page: null });
    },
    [update],
  );
  const commitChainSearch = useCallback(
    (next: string) => {
      update({ cq: next.length > 0 ? next : null, cpage: null });
    },
    [update],
  );

  const statusCounts = venues.data?.statusCounts;
  const venueTotal = statusCounts
    ? statusCounts.ACTIVE +
      statusCounts.ONBOARDING +
      statusCounts.SUSPENDED +
      statusCounts.TERMINATED
    : null;
  const chainTotal = chains.data?.total ?? null;
  const subtitle =
    venueTotal !== null && chainTotal !== null
      ? `${t('venues.venuesCount', { count: venueTotal })} · ${t('venues.chainsCount', { count: chainTotal })}`
      : undefined;

  const venueColumns: DataTableColumn<AdminVenueListItem>[] = [
    {
      key: 'name',
      label: t('venues.colVenue'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div
            className={cn('font-semibold', row.status === 'TERMINATED' ? 'text-muted' : 'text-ink')}
          >
            {row.name}
          </div>
          <div className="mt-px text-[12.5px] text-muted">
            {row.chainName ?? t('venues.independent')}
          </div>
        </div>
      ),
    },
    {
      key: 'address',
      label: t('venues.colAddress'),
      render: (row) => <span className="text-muted">{row.address}</span>,
    },
    {
      key: 'status',
      label: t('venues.colStatus'),
      sortable: true,
      render: (row) => <VenueStatusPill status={row.status} />,
    },
    {
      key: 'createdAt',
      label: t('venues.colJoined'),
      sortable: true,
      cellClassName: 'tabular-nums',
      render: (row) => (
        <span className={cn(row.status === 'TERMINATED' && 'text-muted')}>
          {formatDate(row.createdAt, i18n.language)}
        </span>
      ),
    },
    {
      key: 'trial',
      label: t('venues.colTrial'),
      cellClassName: 'tabular-nums',
      render: (row) => <TrialCell trialEndsAt={row.trialEndsAt} language={i18n.language} />,
    },
    {
      key: 'actions',
      label: t('venues.colActions'),
      align: 'right',
      render: (row) => (
        <span className="flex items-center justify-end gap-[7px]">
          <VenueTrialAction venue={row} />
          <VenueLifecycleActions venue={row} />
        </span>
      ),
    },
  ];

  const chainColumns: DataTableColumn<AdminChainListItem>[] = [
    {
      key: 'name',
      label: t('chains.colChain'),
      render: (row) => {
        const flagged = row.noShowFlagged;
        return (
          <div className={cn('flex min-w-0 items-center gap-[9px]', !flagged && 'pl-6')}>
            {flagged ? (
              <FlagIcon size={15} className="shrink-0 text-danger" label={t('chains.redFlag')} />
            ) : null}
            <div className="min-w-0">
              <div className="font-semibold text-ink">{row.name}</div>
              <div className="mt-px text-[12.5px] text-muted">
                {row.venueCount === 1
                  ? t('chains.singleVenue')
                  : row.ownerEmail !== null
                    ? t('chains.ownerLine', { email: row.ownerEmail })
                    : EM_DASH}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'pib',
      label: t('chains.colPib'),
      render: (row) => <span className="font-mono text-[12.5px] text-muted">{row.pib}</span>,
    },
    {
      key: 'venueCount',
      label: t('chains.colVenueCount'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.venueCount, i18n.language),
    },
    {
      key: 'sold',
      label: t('chains.colSold'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.soldTotal, i18n.language),
    },
    {
      key: 'rate',
      label: t('chains.colRate'),
      align: 'right',
      render: (row) => (
        <RateCell
          rate={row.noShowRate}
          flagged={row.noShowFlagged}
          count={row.noShowCount}
          language={i18n.language}
        />
      ),
    },
    {
      key: 'pricing',
      label: t('chains.colPricing'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-[12.5px] text-muted tabular-nums">
          {`${formatBagFee(row, i18n.language)} / ${formatPrice(row.monthlyFeePerVenue, i18n.language)}`}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('chains.colStatus'),
      render: (row) => <VenueStatusPill status={row.status} />,
    },
    {
      key: 'open',
      label: '',
      align: 'right',
      render: (row) => (
        <Link
          to={`/admin/chains/${row.id}`}
          title={t('chains.openChain')}
          aria-label={t('chains.openChain')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-muted"
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <ChevronRightIcon size={15} />
        </Link>
      ),
    },
  ];

  const header = (
    <div className="flex items-end justify-between gap-5">
      <PageHeading title={t('pages.venues')} subtitle={subtitle} />
      <button
        type="button"
        onClick={() => {
          setNewChainOpen(true);
        }}
        className="inline-flex shrink-0 items-center gap-[9px] rounded-xl bg-primary-strong px-[17px] py-[11px] text-[14.5px] font-bold text-on-primary"
      >
        <PlusIcon />
        {t('venues.newChain')}
      </button>
    </div>
  );

  const tabs = (
    <div className="flex items-center gap-6 border-b border-border">
      <TabButton
        active={tab === 'venues'}
        label={t('venues.tabVenues')}
        count={venueTotal}
        onClick={() => {
          update({ tab: null });
        }}
      />
      <TabButton
        active={tab === 'chains'}
        label={t('venues.tabChains')}
        count={chainTotal}
        onClick={() => {
          update({ tab: 'chains' });
        }}
      />
    </div>
  );

  const rangeLabel = (total: number, currentPage: number) => {
    const from = total === 0 ? 0 : (currentPage - 1) * ADMIN_LIST_PAGE_SIZE + 1;
    const to = Math.min(total, currentPage * ADMIN_LIST_PAGE_SIZE);
    return t('venues.rangeLabel', { from, to, total, pageSize: ADMIN_LIST_PAGE_SIZE });
  };

  let body;
  if (tab === 'venues') {
    const data = venues.data;
    if (venues.isPending) {
      body = <p className="text-muted">{t('shell.loading')}</p>;
    } else if (venues.isError || !data) {
      body = (
        <p role="alert" className="text-danger-ink">
          {t('venues.error')}
        </p>
      );
    } else {
      const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
      body = (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <FilterPill
                active={status === null}
                label={t('venues.filterAll')}
                count={venueTotal ?? 0}
                onClick={() => {
                  update({ status: null, page: null });
                }}
              />
              {VENUE_STATUS_FILTERS.map((filterStatus) => (
                <FilterPill
                  key={filterStatus}
                  active={status === filterStatus}
                  label={t(FILTER_KEY[filterStatus])}
                  count={data.statusCounts[filterStatus]}
                  onClick={() => {
                    update({ status: filterStatus, page: null });
                  }}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchBox
                value={q}
                placeholder={t('venues.searchPlaceholder')}
                onCommit={commitVenueSearch}
              />
              <SelectMenu
                value={chainId ?? 'all'}
                onValueChange={(next) => {
                  update({ chain: next === 'all' ? null : next, page: null });
                }}
                ariaLabel={t('venues.allChains')}
                className="h-[38px] rounded-[11px] px-[13px] text-[13.5px] font-semibold text-muted"
                options={[
                  { value: 'all', label: t('venues.allChains') },
                  ...(chainOptions.data?.items.map((chain) => ({
                    value: chain.id,
                    label: chain.name,
                  })) ?? []),
                ]}
              />
            </div>
          </div>
          <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
            <DataTable<AdminVenueListItem>
              columns={venueColumns}
              rows={data.items}
              rowKey={(row) => row.id}
              emptyText={t('venues.empty')}
              cellPadding="px-[22px] py-[13px]"
              headerCellPadding="px-[22px] py-[11px]"
              headerRowClassName="border-y border-border text-[10px]"
              rowClassName={(row) => (row.status === 'SUSPENDED' ? 'bg-surface-2' : undefined)}
              sort={{
                key: sort,
                desc,
                onChange: (key) => {
                  const nextDesc = sort === key ? !desc : false;
                  update({ sort: key, desc: String(nextDesc), page: null });
                },
              }}
              pagination={{
                variant: 'numbered',
                page: data.page,
                pageCount,
                onPageChange: (next) => {
                  update({ page: String(next) });
                },
                rangeLabel: rangeLabel(data.total, data.page),
                pageLabel: rangeLabel(data.total, data.page),
                prevText: t('venues.prevAria'),
                nextText: t('venues.nextAria'),
                prevAriaLabel: t('venues.prevAria'),
                nextAriaLabel: t('venues.nextAria'),
              }}
            />
          </section>
        </>
      );
    }
  } else {
    const data = chains.data;
    if (chains.isPending) {
      body = <p className="text-muted">{t('shell.loading')}</p>;
    } else if (chains.isError || !data) {
      body = (
        <p role="alert" className="text-danger-ink">
          {t('chains.error')}
        </p>
      );
    } else {
      const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
      body = (
        <>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <SearchBox
              value={chainQ}
              placeholder={t('venues.searchPlaceholder')}
              onCommit={commitChainSearch}
            />
          </div>
          <div>
            <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
              <DataTable<AdminChainListItem>
                columns={chainColumns}
                rows={data.items}
                rowKey={(row) => row.id}
                emptyText={t('chains.empty')}
                cellPadding="px-[22px] py-[13px]"
                headerCellPadding="px-[22px] py-[11px]"
                headerRowClassName="border-y border-border text-[10px]"
                rowClassName={(row) => (row.status === 'SUSPENDED' ? 'bg-surface-2' : undefined)}
                onRowClick={(row) => {
                  void navigate(`/admin/chains/${row.id}`);
                }}
                pagination={{
                  variant: 'numbered',
                  page: data.page,
                  pageCount,
                  onPageChange: (next) => {
                    update({ cpage: String(next) });
                  },
                  rangeLabel: rangeLabel(data.total, data.page),
                  pageLabel: rangeLabel(data.total, data.page),
                  prevText: t('venues.prevAria'),
                  nextText: t('venues.nextAria'),
                  prevAriaLabel: t('venues.prevAria'),
                  nextAriaLabel: t('venues.nextAria'),
                }}
              />
            </section>
            {/* The billing footnote under the table card. */}
            <p className="mt-2.5 px-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
              {t('chains.footnote')}
            </p>
          </div>
        </>
      );
    }
  }

  return (
    <>
      {header}
      {tabs}
      {body}
      {newChainOpen ? <NewChainDialog open onOpenChange={setNewChainOpen} /> : null}
    </>
  );
}
