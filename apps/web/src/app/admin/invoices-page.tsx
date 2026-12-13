import type {
  AdminInvoiceItem,
  AdminInvoiceProjection,
  AdminInvoiceProjectionItem,
} from '@so/contracts';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { useAdminInvoiceList, useAdminInvoiceProjection } from '../../lib/admin-invoices';
import { ADMIN_LIST_PAGE_SIZE } from '../../lib/admin-shared';
import { cn } from '../../lib/cn';
import { EM_DASH, formatDate, formatNumber } from '../../lib/format';
import {
  currentPeriod,
  formatPeriod,
  periodLockDate,
  recentPeriods,
} from '../../lib/invoice-format';
import { SelectMenu } from '../../ui/select-menu';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { ArrowRightIcon, CheckIcon, InvoicesIcon } from './icons';
import {
  InvoiceStatusPill,
  IssueInvoiceDialog,
  MarkPaidInvoiceDialog,
  type InvoiceDialogTarget,
} from './invoice-dialogs';
import { PageHeading } from './page-heading';

/** U+2212 — the real minus rendered on corrections. */
const MINUS = '−';

type InvoiceStatusFilter = 'DRAFT' | 'ISSUED' | 'PAID';
const STATUS_FILTERS: readonly InvoiceStatusFilter[] = ['DRAFT', 'ISSUED', 'PAID'];

function parseStatus(raw: string | null): InvoiceStatusFilter | null {
  return raw === 'DRAFT' || raw === 'ISSUED' || raw === 'PAID' ? raw : null;
}

function parsePage(raw: string | null): number {
  const parsed = Number(raw ?? '1');
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parsePeriod(raw: string | null): string {
  return raw !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : currentPeriod(new Date());
}

/** Right-aligned corrections cell: „−80" (real minus, danger) — muted „—" at 0. */
function CorrectionCell({
  value,
  language,
  bold,
}: {
  value: number;
  language: string;
  bold?: boolean;
}) {
  if (value === 0) return <span className="text-muted">{EM_DASH}</span>;
  return (
    <span className={cn('tabular-nums text-danger-ink', bold && 'font-bold')}>
      {`${MINUS}${formatNumber(Math.abs(value), language)}`}
    </span>
  );
}

/**
 * The live current-period card („Tekući obračun"): the per-chain
 * projection rendered when the CURRENT period has no invoices yet. A pure
 * read — no invoice exists, so there are no status pills, no actions and the
 * rows are not clickable.
 */
function ProjectionCard({
  projection,
  showSums = true,
}: {
  projection: AdminInvoiceProjection;
  showSums?: boolean;
}) {
  const { t, i18n } = useTranslation('admin');

  const columns: DataTableColumn<AdminInvoiceProjectionItem>[] = [
    {
      key: 'chain',
      label: t('invoices.colChain'),
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{row.chainName}</div>
          <div className="mt-px text-[12.5px] text-muted">
            {t('venues.venuesCount', { count: row.venueCount })}
          </div>
        </div>
      ),
    },
    {
      key: 'bags',
      label: t('invoices.colBags'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.bagCount, i18n.language),
    },
    {
      key: 'fee',
      label: t('invoices.colFee'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.feeSum, i18n.language),
    },
    {
      key: 'base',
      label: t('invoices.colBaseProjected'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.projectedBaseSum, i18n.language),
    },
    {
      key: 'corrections',
      label: t('invoices.colCorrections'),
      align: 'right',
      render: (row) => <CorrectionCell value={row.correctionSum} language={i18n.language} />,
    },
    {
      key: 'projectedTotal',
      label: t('invoices.colProjectedTotal'),
      align: 'right',
      render: (row) => (
        <span className="font-display text-[15px] font-bold text-ink tabular-nums">
          {formatNumber(row.projectedTotal, i18n.language)}
        </span>
      ),
    },
  ];

  return (
    <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
      <div className="flex flex-col gap-1.5 px-[22px] pb-4 pt-[18px]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-[17px] font-semibold text-ink">
            {t('invoices.projectionTitle', {
              period: formatPeriod(projection.period, i18n.language),
            })}
          </h2>
          <span className="rounded-full bg-accent-soft px-[9px] py-0.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-accent-ink">
            {t('invoices.projectionChip')}
          </span>
        </div>
        <p className="max-w-[640px] text-[12.5px] leading-normal text-muted">
          {t('invoices.projectionCaption', {
            date: formatDate(periodLockDate(projection.period), i18n.language),
          })}
        </p>
      </div>
      <DataTable<AdminInvoiceProjectionItem>
        columns={columns}
        rows={projection.items}
        rowKey={(row) => row.chainId}
        emptyText={t('invoices.emptyFiltered')}
        cellPadding="px-[22px] py-[13px]"
        headerCellPadding="px-[22px] py-[11px]"
        headerRowClassName="border-y border-border text-[10px]"
        trailingRow={
          !showSums ? undefined : (
            <tr className="border-t border-border-strong bg-bg">
              <td className="px-[22px] py-3.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
                {t('invoices.totalsLabel', {
                  period: formatPeriod(projection.period, i18n.language),
                })}
              </td>
              <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                {formatNumber(projection.sums.bagCount, i18n.language)}
              </td>
              <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                {formatNumber(projection.sums.feeSum, i18n.language)}
              </td>
              <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                {formatNumber(projection.sums.projectedBaseSum, i18n.language)}
              </td>
              <td className="px-[22px] py-3.5 text-right">
                <CorrectionCell
                  value={projection.sums.correctionSum}
                  language={i18n.language}
                  bold
                />
              </td>
              <td className="px-[22px] py-3.5 text-right font-display text-base font-bold tabular-nums text-ink">
                {formatNumber(projection.sums.projectedTotal, i18n.language)}
              </td>
            </tr>
          )
        }
      />
    </section>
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

/** Per-status 32×32 row actions: issue / mark paid / inert. */
function InvoiceRowActions({
  row,
  onIssue,
  onMarkPaid,
}: {
  row: AdminInvoiceItem;
  onIssue: () => void;
  onMarkPaid: () => void;
}) {
  const { t } = useTranslation('admin');
  switch (row.status) {
    case 'DRAFT':
      return (
        <button
          type="button"
          title={t('invoices.actionIssue')}
          aria-label={t('invoices.actionIssue')}
          onClick={(event) => {
            event.stopPropagation();
            onIssue();
          }}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-primary-strong bg-surface text-primary-text"
        >
          <ArrowRightIcon />
        </button>
      );
    case 'ISSUED':
    case 'OVERDUE':
      return (
        <button
          type="button"
          title={t('invoices.actionMarkPaid')}
          aria-label={t('invoices.actionMarkPaid')}
          onClick={(event) => {
            event.stopPropagation();
            onMarkPaid();
          }}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-success bg-success-soft text-success-ink"
        >
          <CheckIcon size={15} />
        </button>
      );
    case 'PAID':
      return <span className="text-muted">{EM_DASH}</span>;
    default:
      return row.status satisfies never;
  }
}

function toDialogTarget(row: AdminInvoiceItem): InvoiceDialogTarget {
  return {
    id: row.id,
    chainName: row.chainName,
    period: row.period,
    total: row.total,
    openDisputeCount: row.openDisputeCount,
  };
}

/**
 * „Fakture": one server-driven page per
 * period. URL params period/status/chainId/page; the chainId deep link comes
 * from the chain detail KPI card. There is no free-text search (the API has no
 * `q`) and no bulk „Izdaj nacrte" header button (no bulk-issue endpoint; drafts are issued per chain).
 */
export function AdminInvoicesPage() {
  const { t, i18n } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [issueTarget, setIssueTarget] = useState<InvoiceDialogTarget | null>(null);
  const [paidTarget, setPaidTarget] = useState<InvoiceDialogTarget | null>(null);

  const period = parsePeriod(searchParams.get('period'));
  const status = parseStatus(searchParams.get('status'));
  const chainId = searchParams.get('chainId');
  const page = parsePage(searchParams.get('page'));

  const list = useAdminInvoiceList({ period, status, chainId, page });
  // 5b: the live projection fills the gap ONLY while the current period has no
  // invoices AT ALL — the fetch gate must mirror the render gate (allCount),
  // or a status filter that merely filters everything out would fire a wasted
  // request for a period that does have invoices.
  const isCurrentPeriod = period === currentPeriod(new Date());
  const listScopeCount = list.data
    ? status === null
      ? list.data.total
      : list.data.statusCounts.DRAFT + list.data.statusCounts.ISSUED + list.data.statusCounts.PAID
    : undefined;
  const projection = useAdminInvoiceProjection(period, isCurrentPeriod && listScopeCount === 0);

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

  const periods = recentPeriods(new Date(), 12);
  const periodOptions = (periods.includes(period) ? periods : [...periods, period]).map(
    (option) => ({ value: option, label: formatPeriod(option, i18n.language) }),
  );

  const statusCounts = list.data?.statusCounts;
  const subtitle = statusCounts
    ? t('invoices.subtitle', {
        drafts: t('invoices.draftCount', { count: statusCounts.DRAFT }),
      })
    : undefined;

  /** Params the statement page needs to link back to this exact list view. */
  const detailSearch = (() => {
    const search = new URLSearchParams();
    search.set('period', period);
    if (status) search.set('status', status);
    if (chainId) search.set('chainId', chainId);
    return `?${search.toString()}`;
  })();

  const columns: DataTableColumn<AdminInvoiceItem>[] = [
    {
      key: 'chain',
      label: t('invoices.colChain'),
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{row.chainName}</div>
          <div className="mt-px text-[12.5px] text-muted">
            {t('venues.venuesCount', { count: row.venueCount })}
          </div>
        </div>
      ),
    },
    {
      key: 'period',
      label: t('invoices.colPeriod'),
      render: (row) => (
        <span className="text-[13px] text-muted">{formatPeriod(row.period, i18n.language)}</span>
      ),
    },
    {
      key: 'bags',
      label: t('invoices.colBags'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.bagCount, i18n.language),
    },
    {
      key: 'fee',
      label: t('invoices.colFee'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.feeSum, i18n.language),
    },
    {
      key: 'base',
      label: t('invoices.colBase'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.baseSum, i18n.language),
    },
    {
      key: 'corrections',
      label: t('invoices.colCorrections'),
      align: 'right',
      render: (row) => <CorrectionCell value={row.correctionSum} language={i18n.language} />,
    },
    {
      key: 'total',
      label: t('invoices.colTotal'),
      align: 'right',
      render: (row) => (
        <span className="font-display text-[15px] font-bold text-ink tabular-nums">
          {formatNumber(row.total, i18n.language)}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('invoices.colStatus'),
      render: (row) => <InvoiceStatusPill status={row.status} />,
    },
    {
      key: 'actions',
      label: t('invoices.colActions'),
      align: 'right',
      render: (row) => (
        <InvoiceRowActions
          row={row}
          onIssue={() => {
            setIssueTarget(toDialogTarget(row));
          }}
          onMarkPaid={() => {
            setPaidTarget(toDialogTarget(row));
          }}
        />
      ),
    },
  ];

  const header = (
    <div className="flex items-end justify-between gap-5">
      <PageHeading title={t('pages.invoices')} subtitle={subtitle} />
      <div className="flex shrink-0 flex-col items-end gap-[7px]">
        <SelectMenu
          value={period}
          onValueChange={(next) => {
            update({ period: next, page: null });
          }}
          ariaLabel={t('invoices.periodAria')}
          className="h-[38px] rounded-[11px] px-4 text-[14.5px] font-bold"
          options={periodOptions}
        />
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
          {t('invoices.periodLock', {
            date: formatDate(periodLockDate(period), i18n.language),
          })}
        </span>
      </div>
    </div>
  );

  let body;
  if (list.isPending) {
    body = <p className="text-muted">{t('shell.loading')}</p>;
  } else if (list.isError || !list.data) {
    body = (
      <p role="alert" className="text-danger-ink">
        {t('invoices.error')}
      </p>
    );
  } else {
    const data = list.data;
    // „Sve" counts the WHOLE period/chain scope, including statuses without a
    // pill (OVERDUE): with no status filter the envelope `total` IS that number;
    // under a status filter `total` is the filtered count, so fall back to the
    // pill sum (best available — the envelope carries no scope-wide count then).
    const allCount =
      status === null
        ? data.total
        : data.statusCounts.DRAFT + data.statusCounts.ISSUED + data.statusCounts.PAID;
    const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
    const rangeLabel = (() => {
      const from = data.total === 0 ? 0 : (data.page - 1) * ADMIN_LIST_PAGE_SIZE + 1;
      const to = Math.min(data.total, data.page * ADMIN_LIST_PAGE_SIZE);
      return t('venues.rangeLabel', {
        from,
        to,
        total: data.total,
        pageSize: ADMIN_LIST_PAGE_SIZE,
      });
    })();

    const pills = (
      <div className="flex flex-wrap items-center gap-2">
        <FilterPill
          active={status === null}
          label={t('invoices.filterAll')}
          count={allCount}
          onClick={() => {
            update({ status: null, page: null });
          }}
        />
        {STATUS_FILTERS.map((filterStatus) => (
          <FilterPill
            key={filterStatus}
            active={status === filterStatus}
            label={t(`invoiceStatus.${filterStatus}`)}
            count={data.statusCounts[filterStatus]}
            onClick={() => {
              update({ status: filterStatus, page: null });
            }}
          />
        ))}
      </div>
    );

    if (allCount === 0) {
      // Empty period: the generation note only makes sense
      // for a period that has not locked yet — past periods get the title only.
      const upcoming = period >= currentPeriod(new Date());
      const emptyState = (
        <div className="flex flex-col items-center rounded-[20px] border border-border-strong bg-surface px-10 py-[52px] text-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl border border-border bg-bg text-muted">
            <InvoicesIcon size={24} strokeWidth={1.8} />
          </div>
          <h2 className="mt-[18px] font-display text-xl font-semibold text-ink">
            {t('invoices.emptyTitle', { period: formatPeriod(period, i18n.language) })}
          </h2>
          {upcoming ? (
            <p className="mt-2 max-w-[380px] text-[14.5px] leading-normal text-muted">
              {t('invoices.emptyBody', {
                date: formatDate(periodLockDate(period), i18n.language),
              })}
            </p>
          ) : null}
        </div>
      );
      // 5b: the current period shows the live projection instead of the empty
      // state; when there is nothing to project either, fall back to it.
      if (!isCurrentPeriod) {
        body = emptyState;
      } else if (projection.isPending) {
        body = <p className="text-muted">{t('shell.loading')}</p>;
      } else if (projection.isError || !projection.data) {
        body = (
          <p role="alert" className="text-danger-ink">
            {t('invoices.error')}
          </p>
        );
      } else {
        // A chainId deep-link narrows the projection to that chain; the
        // whole-network sums row would lie under the filter, so it drops
        // (display filtering only — every number stays server-computed).
        const visibleItems =
          chainId === null
            ? projection.data.items
            : projection.data.items.filter((item) => item.chainId === chainId);
        if (visibleItems.length === 0) {
          body = emptyState;
        } else {
          body = (
            <ProjectionCard
              projection={{ ...projection.data, items: visibleItems }}
              showSums={chainId === null}
            />
          );
        }
      }
    } else {
      body = (
        <>
          <div className="flex flex-wrap items-center justify-end gap-3">{pills}</div>
          <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
            <DataTable<AdminInvoiceItem>
              columns={columns}
              rows={data.items}
              rowKey={(row) => row.id}
              emptyText={t('invoices.emptyFiltered')}
              cellPadding="px-[22px] py-[13px]"
              headerCellPadding="px-[22px] py-[11px]"
              headerRowClassName="border-y border-border text-[10px]"
              onRowClick={(row) => {
                void navigate({ pathname: `/admin/invoices/${row.id}`, search: detailSearch });
              }}
              trailingRow={
                <tr className="border-t border-border-strong bg-bg">
                  <td
                    colSpan={2}
                    className="px-[22px] py-3.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted"
                  >
                    {t('invoices.totalsLabel', {
                      period: formatPeriod(period, i18n.language),
                    })}
                  </td>
                  <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                    {formatNumber(data.sums.bagCount, i18n.language)}
                  </td>
                  <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                    {formatNumber(data.sums.feeSum, i18n.language)}
                  </td>
                  <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                    {formatNumber(data.sums.baseSum, i18n.language)}
                  </td>
                  <td className="px-[22px] py-3.5 text-right">
                    <CorrectionCell value={data.sums.correctionSum} language={i18n.language} bold />
                  </td>
                  <td className="px-[22px] py-3.5 text-right font-display text-base font-bold tabular-nums text-ink">
                    {formatNumber(data.sums.totalSum, i18n.language)}
                  </td>
                  <td colSpan={2} />
                </tr>
              }
              pagination={{
                variant: 'numbered',
                page: data.page,
                pageCount,
                onPageChange: (next) => {
                  update({ page: String(next) });
                },
                rangeLabel,
                pageLabel: rangeLabel,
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
  }

  return (
    <>
      {header}
      {body}
      {issueTarget ? (
        <IssueInvoiceDialog
          open
          target={issueTarget}
          onOpenChange={() => {
            setIssueTarget(null);
          }}
        />
      ) : null}
      {paidTarget ? (
        <MarkPaidInvoiceDialog
          open
          target={paidTarget}
          onOpenChange={() => {
            setPaidTarget(null);
          }}
        />
      ) : null}
    </>
  );
}
