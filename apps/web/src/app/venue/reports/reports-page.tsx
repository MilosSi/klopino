import { BILLING_ITEM_TYPES } from '@so/contracts';
import type { BillingItemType, InvoiceResponse, StaffMeResponse } from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { downloadApiFile } from '../../../lib/api-client';
import { cn } from '../../../lib/cn';
import { CURRENCY_UNIT, formatNumber, formatPrice, localeTag } from '../../../lib/format';
import { invoicePdfFilename } from '../../../lib/invoice-format';
import { useChainInvoices, useStatement } from '../../../lib/reports';
import { Button } from '../../../ui/button';
import { Combobox } from '../../../ui/combobox';
import { IconButton } from '../../../ui/icon-button';
import { SelectMenu } from '../../../ui/select-menu';
import { DataTable, type DataTableColumn } from '../../../ui/table';
import type { VenueShellContext } from '../venue-shell';
import {
  aggregateStatement,
  formatPeriod,
  paginate,
  recentPeriods,
  sortInvoices,
  toCsv,
  type InvoiceSortKey,
  type StatementSummary,
  type TypeLine,
} from './report-logic';

/**
 * How far back the month picker reaches. The statement is always ONE month per
 * query, so a longer history never needs pagination — only a searchable list.
 */
const MONTHS_BACK = 24;

/** Trigger a client-side download of an in-memory CSV. */
function downloadCsv(filename: string, rows: readonly (readonly (string | number)[])[]): void {
  const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Download arrow (into tray) — stroke-only, matches the admin icon set. */
function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path d="M12 4v11" strokeLinecap="round" />
      <path d="m7 11 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 20h14" strokeLinecap="round" />
    </svg>
  );
}

interface VenueRef {
  readonly id: string;
  readonly name: string;
}

function formatDate(date: Date | null, language: string): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat(localeTag(language), { dateStyle: 'medium' }).format(date);
}

/** One aggregated statement line: label, count × unit (when uniform), sum. */
function StatementLine({ type, line }: { type: BillingItemType; line: TypeLine }) {
  const { t, i18n } = useTranslation('venue');
  if (line.count === 0) return null;
  const unit = line.amount % line.count === 0 ? line.amount / line.count : null;
  return (
    <li className="flex items-baseline justify-between gap-3 rounded-[11px] border border-border bg-surface/70 px-3.5 py-2.5">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{t(`izvestaji.type.${type}`)}</span>
        {unit !== null && line.count > 1 ? (
          <span className="block text-[12.5px] text-muted tabular-nums">
            {line.count} × {formatNumber(unit, i18n.language)}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-sm font-bold text-ink tabular-nums">
        {formatPrice(line.amount, i18n.language)}
      </span>
    </li>
  );
}

const INVOICE_PILL: Record<InvoiceResponse['status'], string> = {
  DRAFT: 'bg-surface-2 text-muted',
  ISSUED: 'bg-info-soft text-info-ink',
  PAID: 'bg-success-soft text-success-ink',
  OVERDUE: 'bg-danger-soft text-danger-ink',
};

/** How many invoice rows per page — one year at a glance. */
const INVOICES_PAGE_SIZE = 12;

/**
 * Chain invoices — one row per monthly invoice. Every value column
 * sorts (missing dates last), and long histories paginate a year at a time so
 * ten years of invoices never means endless scrolling. CSV export carries the
 * FULL sorted list, not just the visible page.
 */
function InvoicesCard({
  invoices,
  chainId,
}: {
  invoices: InvoiceResponse[];
  chainId: string | null;
}) {
  const { t, i18n } = useTranslation('venue');
  const [sortKey, setSortKey] = useState<InvoiceSortKey>('period');
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(1);
  const [downloadError, setDownloadError] = useState(false);

  const toggleSort = (key: InvoiceSortKey) => {
    if (key === sortKey) {
      setDesc((previous) => !previous);
    } else {
      setSortKey(key);
      setDesc(true);
    }
    setPage(1);
  };

  const sorted = sortInvoices(invoices, sortKey, desc);
  const { rows, pageCount } = paginate(sorted, page, INVOICES_PAGE_SIZE);

  const columns: DataTableColumn<InvoiceResponse>[] = [
    {
      key: 'period',
      label: t('izvestaji.col.period'),
      sortable: true,
      cellClassName: 'font-medium text-ink',
      render: (invoice) => formatPeriod(invoice.period, i18n.language),
    },
    {
      key: 'total',
      label: t('izvestaji.col.total'),
      sortable: true,
      align: 'right',
      cellClassName: 'font-bold text-ink tabular-nums',
      render: (invoice) => formatPrice(invoice.total, i18n.language),
    },
    {
      key: 'status',
      label: t('izvestaji.col.status'),
      render: (invoice) => (
        <span
          className={cn(
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold',
            INVOICE_PILL[invoice.status],
          )}
        >
          {t(`izvestaji.status.${invoice.status}`)}
        </span>
      ),
    },
    {
      key: 'issuedAt',
      label: t('izvestaji.col.issued'),
      sortable: true,
      cellClassName: 'text-muted tabular-nums',
      render: (invoice) => formatDate(invoice.issuedAt, i18n.language),
    },
    {
      key: 'paidAt',
      label: t('izvestaji.col.paid'),
      sortable: true,
      cellClassName: 'text-muted tabular-nums',
      render: (invoice) => formatDate(invoice.paidAt, i18n.language),
    },
    {
      key: 'actions',
      label: t('izvestaji.col.actions'),
      align: 'right',
      render: (invoice) => {
        // Only an issued document downloads: a DRAFT has no number.
        const number = invoice.number;
        if (chainId === null || number === null || invoice.status === 'DRAFT') return null;
        return (
          <IconButton
            label={t('izvestaji.downloadPdf')}
            onClick={() => {
              setDownloadError(false);
              downloadApiFile(
                `/chains/${chainId}/invoices/${invoice.id}/pdf`,
                invoicePdfFilename(number),
              ).catch(() => {
                setDownloadError(true);
              });
            }}
          >
            <DownloadIcon />
          </IconButton>
        );
      },
    },
  ];

  const exportCsv = () =>
    downloadCsv('fakture.csv', [
      [
        t('izvestaji.col.period'),
        t('izvestaji.col.total'),
        t('izvestaji.col.status'),
        t('izvestaji.col.issued'),
        t('izvestaji.col.paid'),
      ],
      ...sorted.map((invoice) => [
        invoice.period,
        invoice.total,
        t(`izvestaji.status.${invoice.status}`),
        invoice.issuedAt ? formatDate(invoice.issuedAt, i18n.language) : '',
        invoice.paidAt ? formatDate(invoice.paidAt, i18n.language) : '',
      ]),
    ]);

  return (
    <section className="zc overflow-hidden rounded-[20px] border border-border bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 pb-3.5 pt-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold text-ink">
            {t('izvestaji.invoicesTitle')}
          </h2>
          {/* Scope cue: this table is the whole chain, unlike the per-venue
              statement above — a chain total must never read as a mismatch. */}
          <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
            {t('izvestaji.invoicesSubtitle')}
          </p>
        </div>
        {sorted.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={exportCsv}>
            {t('izvestaji.export')}
          </Button>
        ) : null}
      </div>
      {downloadError ? (
        <p role="alert" className="px-5 pt-3 text-sm text-danger-ink">
          {t('izvestaji.downloadError')}
        </p>
      ) : null}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(invoice) => invoice.id}
        emptyText={t('izvestaji.invoicesEmpty')}
        sort={{ key: sortKey, desc, onChange: (key) => toggleSort(key as InvoiceSortKey) }}
        pagination={{
          page,
          pageCount,
          onPageChange: setPage,
          pageLabel: t('table.page', { page: Math.min(page, pageCount), total: pageCount }),
          prevText: t('table.prev'),
          nextText: t('table.next'),
          prevAriaLabel: t('table.prevPage'),
          nextAriaLabel: t('table.nextPage'),
        }}
      />
    </section>
  );
}

/** "Izveštaji": the monthly statement per venue + chain invoices, OWNER+. */
export function ReportsSection({ venues, me }: { venues: VenueRef[]; me: StaffMeResponse }) {
  const { t, i18n } = useTranslation('venue');
  const [periods] = useState(() => recentPeriods(new Date(), MONTHS_BACK));
  // The PICK is state; the EFFECTIVE id is derived per render so a venue list
  // that grows 0 → 1 after mount (a fresh chain adding its first venue) is
  // picked up without a reload — mirrors the same split in VenueShell.
  const [pickedVenueId, setPickedVenueId] = useState('');
  const venueId = venues.some((venue) => venue.id === pickedVenueId)
    ? pickedVenueId
    : (venues[0]?.id ?? '');
  const [period, setPeriod] = useState(periods[0] ?? '');
  const venueSelectId = useId();
  const monthSelectId = useId();

  const statement = useStatement(venueId, period);
  const isChainOwner = me.role === 'CHAIN_OWNER';
  const invoicesQuery = useChainInvoices(me.chainId, isChainOwner);

  const summary = statement.data ? aggregateStatement(statement.data.items) : null;
  const projectedFee = statement.data?.projectedMonthlyFee ?? null;
  // The big number answers "koliko ću platiti": booked items + what the next
  // generation will add for this period.
  const payable = summary === null ? null : summary.total + (projectedFee ?? 0);
  const venueName = venues.find((venue) => venue.id === venueId)?.name ?? '';

  const exportStatement = (data: StatementSummary) =>
    downloadCsv(`obracun-${period}.csv`, [
      [t('izvestaji.csvType'), t('izvestaji.csvCount'), t('izvestaji.csvAmount')],
      ...BILLING_ITEM_TYPES.filter((type) => data.byType[type].count > 0).map((type) => [
        t(`izvestaji.type.${type}`),
        data.byType[type].count,
        data.byType[type].amount,
      ]),
      ...(projectedFee !== null
        ? [
            [
              `${t('izvestaji.type.MONTHLY_FEE')} (${t('izvestaji.feePendingNote')})`,
              1,
              projectedFee,
            ],
          ]
        : []),
      [t('izvestaji.csvTotal'), '', data.total + (projectedFee ?? 0)],
    ]);

  return (
    <div className="space-y-[18px]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
            {t('izvestaji.title')}
          </h1>
          <p className="mt-1 text-[15px] text-muted">{t('izvestaji.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {venues.length > 1 ? (
            <div>
              <label
                htmlFor={venueSelectId}
                className="mb-1 block font-mono text-[10px] uppercase tracking-[0.08em] text-muted"
              >
                {t('izvestaji.venueLabel')}
              </label>
              <SelectMenu
                id={venueSelectId}
                value={venueId}
                onValueChange={setPickedVenueId}
                className="h-10 min-w-44"
                options={venues.map((venue) => ({ value: venue.id, label: venue.name }))}
              />
            </div>
          ) : null}
          <div>
            <label
              htmlFor={monthSelectId}
              className="mb-1 block font-mono text-[10px] uppercase tracking-[0.08em] text-muted"
            >
              {t('izvestaji.monthLabel')}
            </label>
            {/* Searchable: stays usable when the history grows to years. */}
            <Combobox
              id={monthSelectId}
              value={period}
              onValueChange={setPeriod}
              className="h-10 min-w-40"
              searchPlaceholder={t('izvestaji.monthSearch')}
              emptyText={t('izvestaji.noResults')}
              options={periods.map((value) => ({
                value,
                label: formatPeriod(value, i18n.language),
              }))}
            />
          </div>
        </div>
      </header>

      {/* Statement hero: what this month costs, one line per fee type. */}
      <section
        className="zc-hero rounded-[22px] border border-border-strong p-6 pb-5"
        style={{
          background:
            'linear-gradient(158deg, var(--color-surface) 0%, var(--color-accent-soft-bg) 160%)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
            {t('izvestaji.statementMicro', { venue: venueName })}
          </p>
          {summary && payable !== null && payable > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportStatement(summary)}
              className="shrink-0"
            >
              {t('izvestaji.export')}
            </Button>
          ) : null}
        </div>

        {statement.isError ? (
          <p role="alert" className="mt-4 text-sm text-danger-ink">
            {t('errors.loadFailed')}
          </p>
        ) : (
          <>
            <p className="mt-2 flex items-baseline gap-1.5">
              <span className="font-display text-5xl font-bold leading-tight text-ink tabular-nums">
                {payable !== null ? formatNumber(payable, i18n.language) : '—'}
              </span>
              <span className="text-lg font-semibold text-muted">{CURRENCY_UNIT}</span>
            </p>

            {payable === 0 && summary ? (
              <p className="mt-3 text-sm text-muted">{t('izvestaji.empty')}</p>
            ) : summary ? (
              <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <StatementLine type="BAG_FEE" line={summary.byType.BAG_FEE} />
                <StatementLine type="MONTHLY_FEE" line={summary.byType.MONTHLY_FEE} />
                {projectedFee !== null ? (
                  // The fee the NEXT generation adds — dashed = announced, not booked.
                  <li className="flex items-baseline justify-between gap-3 rounded-[11px] border border-dashed border-border-strong bg-surface/70 px-3.5 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-ink">
                        {t('izvestaji.type.MONTHLY_FEE')}
                      </span>
                      <span className="block text-[12.5px] text-muted">
                        {t('izvestaji.feePendingNote')}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold text-ink tabular-nums">
                      {formatPrice(projectedFee, i18n.language)}
                    </span>
                  </li>
                ) : null}
                <StatementLine type="DISPUTE_CORRECTION" line={summary.byType.DISPUTE_CORRECTION} />
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">{t('shell.loading')}</p>
            )}

            <p className="mt-4 text-xs text-muted">{t('izvestaji.statementNote')}</p>
          </>
        )}
      </section>

      {isChainOwner ? (
        invoicesQuery.isError ? (
          <p role="alert" className="text-sm text-danger-ink">
            {t('errors.loadFailed')}
          </p>
        ) : (
          <InvoicesCard invoices={invoicesQuery.data ?? []} chainId={me.chainId} />
        )
      ) : null}
    </div>
  );
}

/** Route wrapper: pulls venues + identity from the shell outlet context. */
export function ReportsRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return <ReportsSection venues={context.venues} me={context.me} />;
}
