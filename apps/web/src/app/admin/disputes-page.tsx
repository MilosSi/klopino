import type { DisputeQueueItem, DisputeQueueResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  DISPUTE_PAGE_SIZE,
  useAdminDisputeBadge,
  useAdminDisputeQueue,
  type DisputeFilter,
} from '../../lib/admin-overview';
import { cn } from '../../lib/cn';
import { EM_DASH, formatDate, formatWindow } from '../../lib/format';
import { Badge } from '../../ui/badge';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { formatSlaDuration, slaInfo, useNow } from './dispute-sla';
import { CheckIcon, ChevronRightIcon } from './icons';
import { PageHeading } from './page-heading';

/** Status pill semantics: soft bg + ink text; venue-favour is muted. */
const STATUS_TONE: Record<DisputeQueueItem['status'], 'danger' | 'success' | 'neutral' | 'accent'> =
  {
    OPEN: 'danger',
    RESOLVED_BUYER: 'success',
    RESOLVED_VENUE: 'neutral',
    AUTO_RESOLVED_BUYER: 'accent',
  };

export function DisputeStatusPill({
  status,
  className,
}: {
  status: DisputeQueueItem['status'];
  className?: string;
}) {
  const { t } = useTranslation('admin');
  return (
    <Badge
      tone={STATUS_TONE[status]}
      className={cn(
        'py-[3px] font-semibold tracking-normal',
        status === 'RESOLVED_VENUE' && 'border border-border',
        className,
      )}
    >
      {t(`disputeStatus.${status}`)}
    </Badge>
  );
}

/** The three SLA pill variants (danger past deadline, warning < 8h, neutral). */
function SlaPill({ deadline, now }: { deadline: Date; now: number }) {
  const { t } = useTranslation('admin');
  const sla = slaInfo(deadline, now);
  const dur = formatSlaDuration(sla.minutes, t);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-xs tabular-nums',
        sla.kind === 'overdue' && 'bg-danger-soft font-bold text-danger-ink',
        sla.kind === 'warning' && 'bg-warning-soft font-bold text-warning-ink',
        sla.kind === 'neutral' && 'border border-border bg-surface-2 font-semibold text-muted',
      )}
    >
      {sla.kind === 'overdue'
        ? t('disputes.slaOverdue', { dur })
        : t('disputes.slaRemaining', { dur })}
    </span>
  );
}

function subtitleText(
  data: DisputeQueueResponse,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (data.openCount === 0) return t('disputes.subtitleNoOpen');
  const open = t('disputes.subtitleOpen', { count: data.openCount });
  if (data.overdueCount === 0) return open;
  return `${open} · ${t('disputes.subtitleOverdue', { count: data.overdueCount })}`;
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
 * Sporovi — the admin's working inbox. Server owns
 * ordering (open-first, oldest-first) and pagination; the URL owns the filter
 * so refresh/back keep state. SLA pills recompute on a 60s tick.
 */
export function AdminDisputesPage() {
  const { t, i18n } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const now = useNow();

  const filter: DisputeFilter = searchParams.get('filter') === 'all' ? 'all' : 'open';
  const pageParam = Number(searchParams.get('page') ?? '1');
  const page = Number.isInteger(pageParam) && pageParam >= 1 ? pageParam : 1;

  const queue = useAdminDisputeQueue({ filter, page });
  const badge = useAdminDisputeBadge();

  const data = queue.data;
  const oldestOpenId = badge.data?.items[0]?.id;
  const openCount = data?.openCount ?? badge.data?.openCount ?? 0;

  const detailPath = (id: string) => `/admin/disputes/${id}?filter=${filter}`;
  const setFilter = (next: DisputeFilter) => {
    // Switching the filter always resets to page 1.
    setSearchParams({ filter: next });
  };

  const columns: DataTableColumn<DisputeQueueItem>[] = [
    {
      key: 'code',
      label: t('disputes.colCode'),
      render: (row) => (
        <Link
          to={detailPath(row.id)}
          className={cn(
            'font-mono text-[12.5px] font-bold',
            row.status === 'OPEN' ? 'text-primary-text' : 'text-muted',
          )}
        >
          {row.code}
        </Link>
      ),
    },
    {
      key: 'venue',
      label: t('disputes.colVenue'),
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{row.venue.name}</div>
          <div className="mt-px text-[12.5px] text-muted">{row.venue.address}</div>
        </div>
      ),
    },
    {
      key: 'buyer',
      label: t('disputes.colBuyer'),
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{row.buyerName}</div>
          <div className="mt-px font-mono text-xs text-muted">{row.buyerPhoneMasked}</div>
        </div>
      ),
    },
    {
      key: 'dateWindow',
      label: t('disputes.colDateWindow'),
      render: (row) => (
        <div>
          <div>{formatDate(new Date(`${row.reservationDate}T00:00:00`), i18n.language)}</div>
          <div className="mt-px text-[12.5px] text-muted tabular-nums">
            {formatWindow(row.windowStartUtc, row.windowEndUtc, i18n.language)}
          </div>
        </div>
      ),
    },
    {
      key: 'deadline',
      label: t('disputes.colDeadline'),
      render: (row) =>
        row.status === 'OPEN' && row.decisionDeadlineUtc ? (
          <SlaPill deadline={row.decisionDeadlineUtc} now={now} />
        ) : (
          <span className="text-muted">{EM_DASH}</span>
        ),
    },
    {
      key: 'status',
      label: t('disputes.colStatus'),
      render: (row) => <DisputeStatusPill status={row.status} />,
    },
  ];

  const header = (
    <div className="flex items-end justify-between gap-5">
      <PageHeading
        title={t('disputes.title')}
        subtitle={data ? subtitleText(data, t) : undefined}
      />
      {openCount > 0 && oldestOpenId ? (
        <Link
          to={detailPath(oldestOpenId)}
          className="inline-flex shrink-0 items-center gap-[9px] rounded-xl bg-primary-strong px-[17px] py-[11px] text-[14.5px] font-bold text-on-primary"
        >
          {t('disputes.openOldest')}
          <ChevronRightIcon />
        </Link>
      ) : null}
    </div>
  );

  if (queue.isPending) {
    return (
      <>
        {header}
        <p className="text-muted">{t('shell.loading')}</p>
      </>
    );
  }
  if (queue.isError || !data) {
    return (
      <>
        {header}
        <p role="alert" className="text-danger-ink">
          {t('disputes.error')}
        </p>
      </>
    );
  }

  const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
  const from = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const to = Math.min(data.total, data.page * data.pageSize);
  const rangeLabel = t('disputes.rangeLabel', {
    from,
    to,
    total: data.total,
    pageSize: DISPUTE_PAGE_SIZE,
  });

  const pills = (
    <div className="flex items-center gap-2">
      <FilterPill
        active={filter === 'open'}
        label={t('disputes.filterOpen')}
        count={data.openCount}
        onClick={() => setFilter('open')}
      />
      <FilterPill
        active={filter === 'all'}
        label={t('disputes.filterAll')}
        count={data.allCount}
        onClick={() => setFilter('all')}
      />
    </div>
  );

  // All open disputes are resolved — the success empty state replaces the table.
  if (filter === 'open' && data.openCount === 0) {
    return (
      <>
        {header}
        {pills}
        <div className="flex flex-col items-center rounded-[20px] border border-border-strong bg-surface px-10 py-14 text-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl bg-success-soft text-success-ink">
            <CheckIcon size={24} strokeWidth={2.2} />
          </div>
          <h2 className="mt-[18px] font-display text-xl font-semibold text-ink">
            {t('disputes.emptyTitle')}
          </h2>
          <p className="mb-5 mt-2 max-w-[420px] text-[14.5px] leading-normal text-muted">
            {t('disputes.emptyBody')}
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="inline-flex items-center gap-2 rounded-full border border-border-strong px-4 py-2.5 text-[13.5px] font-semibold text-muted"
          >
            {t('disputes.emptyShowAll')}
            <span className="tabular-nums">{data.allCount}</span>
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      {pills}
      <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
        <DataTable<DisputeQueueItem>
          columns={columns}
          rows={data.items}
          rowKey={(row) => row.id}
          emptyText={t('disputes.emptyTitle')}
          cellPadding="px-[22px] py-[13px]"
          headerCellPadding="px-[22px] py-[11px]"
          headerRowClassName="border-y border-border text-[10px]"
          onRowClick={(row) => {
            void navigate(detailPath(row.id));
          }}
          pagination={{
            variant: 'numbered',
            page: data.page,
            pageCount,
            onPageChange: (next) => {
              setSearchParams({ filter, page: String(next) });
            },
            rangeLabel,
            pageLabel: rangeLabel,
            prevText: t('disputes.prevAria'),
            nextText: t('disputes.nextAria'),
            prevAriaLabel: t('disputes.prevAria'),
            nextAriaLabel: t('disputes.nextAria'),
          }}
        />
      </section>
    </>
  );
}
