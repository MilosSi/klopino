import type { AdminInvoiceStatement, AdminStatementLine } from '@so/contracts';
import { useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { useAdminInvoiceStatement, useRecomputeInvoice } from '../../lib/admin-invoices';
import { ApiError, downloadApiFile } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatPercentBp } from '../../lib/bag-fee';
import { EM_DASH, formatDate, formatDateTime, formatNumber, formatPrice } from '../../lib/format';
import { formatPeriod, invoicePdfFilename, periodLastDay } from '../../lib/invoice-format';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { CheckIcon, ChevronLeftIcon, WarnTriangleIcon } from './icons';
import {
  InvoiceStatusPill,
  IssueInvoiceDialog,
  MarkPaidInvoiceDialog,
  type InvoiceDialogTarget,
} from './invoice-dialogs';

/** U+2212 — the real minus on correction amounts. */
const MINUS = '−';
/** In-page anchor of the items card — the mismatch card's „Otvori evidenciju". */
const ITEMS_ANCHOR = 'stavke';

const FILL_BUTTON =
  'rounded-xl bg-primary-strong px-[17px] py-[11px] text-[14.5px] font-bold text-on-primary disabled:opacity-50';

/** One keyed row for the shared DataTable — statement lines carry no own ids. */
interface KeyedLine {
  key: string;
  line: AdminStatementLine;
}

function negative(amount: number, language: string): string {
  return `${MINUS}${formatPrice(Math.abs(amount), language)}`;
}

function LineLabel({ line }: { line: AdminStatementLine }) {
  const { t } = useTranslation('admin');
  switch (line.kind) {
    case 'BAGS':
      return <>{t('invoices.lineBags', { venue: line.venueName })}</>;
    case 'MONTHLY':
      return <>{t('invoices.lineMonthly', { count: line.venueCount })}</>;
    case 'CORRECTION': {
      const code = <span className="font-mono font-bold" />;
      if (line.disputeCode !== null) {
        return (
          <Trans
            t={t}
            i18nKey="invoices.lineCorrectionDispute"
            values={{ code: line.disputeCode }}
            components={{ code }}
          />
        );
      }
      if (line.reservationCode !== null) {
        return (
          <Trans
            t={t}
            i18nKey="invoices.lineCorrectionReservation"
            values={{ code: line.reservationCode }}
            components={{ code }}
          />
        );
      }
      return <>{t('invoices.lineCorrectionOther')}</>;
    }
    default:
      return line satisfies never;
  }
}

/**
 * The statement of one chain invoice (including the
 * control-fail state): the per-venue line items, the „Ukupno za
 * uplatu" footer and the ALWAYS-visible reproducibility control. The list
 * params ride along in the URL so the breadcrumb restores the exact list view.
 */
export function AdminInvoiceStatementPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation('admin');
  const [searchParams] = useSearchParams();
  const statement = useAdminInvoiceStatement(id);
  const recompute = useRecomputeInvoice(id);
  const [issueOpen, setIssueOpen] = useState(false);
  const [paidOpen, setPaidOpen] = useState(false);
  const [downloadError, setDownloadError] = useState(false);

  const backSearch = (() => {
    const keep = new URLSearchParams();
    for (const key of ['period', 'status', 'chainId']) {
      const value = searchParams.get(key);
      if (value !== null) keep.set(key, value);
    }
    const qs = keep.toString();
    return qs.length > 0 ? `?${qs}` : '';
  })();

  const breadcrumb = (
    <Link
      to={`/admin/invoices${backSearch}`}
      className="mb-3.5 flex w-fit items-center gap-2 text-[13.5px] font-semibold text-muted"
    >
      <ChevronLeftIcon />
      {t('pages.invoices')}
    </Link>
  );

  if (statement.isPending) {
    return (
      <div>
        {breadcrumb}
        <p className="text-muted">{t('shell.loading')}</p>
      </div>
    );
  }
  if (statement.isError || !statement.data) {
    return (
      <div>
        {breadcrumb}
        <p role="alert" className="text-danger-ink">
          {t('invoices.statementError')}
        </p>
      </div>
    );
  }

  const d: AdminInvoiceStatement = statement.data;
  const inv = d.invoice;
  const control = d.control;
  const dialogTarget: InvoiceDialogTarget = {
    id: inv.id,
    chainName: d.chain.name,
    period: inv.period,
    total: inv.total,
    openDisputeCount: inv.openDisputeCount,
  };

  // An issued document (ISSUED/OVERDUE/PAID with a number) downloads as
  // PDF; a DRAFT has no number and no legal force, so no button at all.
  const invoiceNumber = inv.number;
  const downloadButton =
    invoiceNumber !== null && inv.status !== 'DRAFT' ? (
      <button
        type="button"
        onClick={() => {
          setDownloadError(false);
          downloadApiFile(`/admin/invoices/${inv.id}/pdf`, invoicePdfFilename(invoiceNumber)).catch(
            () => {
              setDownloadError(true);
            },
          );
        }}
        className="rounded-xl border border-border-strong px-4 py-[11px] text-[14.5px] font-semibold text-ink"
      >
        {t('invoices.downloadPdf')}
      </button>
    ) : null;

  let headerAction: ReactNode;
  switch (inv.status) {
    case 'DRAFT':
      headerAction = (
        <>
          <button
            type="button"
            disabled={!control.matches}
            onClick={() => {
              setIssueOpen(true);
            }}
            className={FILL_BUTTON}
          >
            {t('invoices.actionIssue')}
          </button>
          {!control.matches ? (
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-danger-ink">
              {t('invoices.issueBlockedCaption')}
            </span>
          ) : null}
        </>
      );
      break;
    case 'ISSUED':
    case 'OVERDUE':
      headerAction = (
        <>
          <button
            type="button"
            onClick={() => {
              setPaidOpen(true);
            }}
            className={FILL_BUTTON}
          >
            {t('invoices.actionMarkPaid')}
          </button>
          {inv.dueAt !== null ? (
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
              {t('invoices.dueBy', { date: formatDate(inv.dueAt, i18n.language) })}
            </span>
          ) : null}
        </>
      );
      break;
    case 'PAID':
      headerAction = (
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
          {inv.paidAt !== null
            ? t('invoices.paidOn', { date: formatDate(inv.paidAt, i18n.language) })
            : EM_DASH}
        </span>
      );
      break;
    default:
      headerAction = inv.status satisfies never;
  }

  const rows: KeyedLine[] = d.lines.map((line, index) => ({ key: String(index), line }));

  const columns: DataTableColumn<KeyedLine>[] = [
    {
      key: 'item',
      label: t('invoices.colItem'),
      render: ({ line }) => (
        <span className={cn(line.kind === 'CORRECTION' && 'text-danger-ink')}>
          <LineLabel line={line} />
        </span>
      ),
    },
    {
      key: 'qty',
      label: t('invoices.colQty'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: ({ line }) => {
        if (line.kind === 'BAGS') return formatNumber(line.count, i18n.language);
        // The billable-venue count shows as the MONTHLY quantity.
        if (line.kind === 'MONTHLY') return formatNumber(line.venueCount, i18n.language);
        return <span className="text-danger-ink">{EM_DASH}</span>;
      },
    },
    {
      key: 'unit',
      label: t('invoices.colUnit'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: ({ line }) => {
        if (line.kind === 'CORRECTION') {
          return <span className="text-danger-ink">{negative(line.amount, i18n.language)}</span>;
        }
        // A PERCENT period prints the percent (unitFee is usually null there).
        if (line.kind === 'BAGS' && line.feeModel === 'PERCENT' && line.percentBp !== null) {
          return (
            <span className="text-muted">{formatPercentBp(line.percentBp, i18n.language)}</span>
          );
        }
        if (line.unitFee === null) return <span className="text-muted">{EM_DASH}</span>;
        return <span className="text-muted">{formatPrice(line.unitFee, i18n.language)}</span>;
      },
    },
    {
      key: 'amount',
      label: t('invoices.colAmount'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: ({ line }) =>
        line.kind === 'CORRECTION' ? (
          <span className="font-bold text-danger-ink">{negative(line.amount, i18n.language)}</span>
        ) : (
          <span className="font-semibold text-ink">{formatPrice(line.amount, i18n.language)}</span>
        ),
    },
  ];

  const controlBlock = control.matches ? (
    <div className="mt-4 flex items-center gap-[11px] rounded-[13px] border border-success bg-success-soft px-[18px] py-[13px] text-success-ink">
      <CheckIcon size={18} strokeWidth={2.6} className="shrink-0" />
      <span className="font-mono text-[12.5px] font-bold tracking-[0.02em] tabular-nums">
        {t('invoices.controlMatch', {
          recomputed: formatNumber(control.recomputed, i18n.language),
          stored: formatNumber(control.stored, i18n.language),
        })}
      </span>
      <span className="ml-auto text-[12.5px] opacity-80">
        {t('invoices.controlLast', {
          when: formatDateTime(control.computedAt, i18n.language),
        })}
      </span>
    </div>
  ) : (
    <div className="mt-4">
      <div className="flex items-start gap-3 rounded-[13px] border border-danger bg-danger-soft px-[18px] py-[15px] text-danger-ink">
        <WarnTriangleIcon size={19} className="mt-px shrink-0" />
        <div>
          <p className="font-mono text-[12.5px] font-bold tabular-nums">
            {t('invoices.controlMismatch', {
              recomputed: formatNumber(control.recomputed, i18n.language),
              stored: formatNumber(control.stored, i18n.language),
            })}
          </p>
          <p className="mt-[5px] text-[13px] leading-normal">
            <Trans
              t={t}
              i18nKey="invoices.controlMismatchBody"
              values={{
                diff: formatNumber(Math.abs(control.stored - control.recomputed), i18n.language),
              }}
              components={{ b: <b /> }}
            />
          </p>
        </div>
      </div>
      {recompute.isError ? (
        <p role="alert" className="mt-3 text-right text-sm text-danger-ink">
          {recompute.error instanceof ApiError && recompute.error.code === 'INVOICE_NOT_DRAFT'
            ? t('invoices.errNotDraft')
            : t('venues.actionError')}
        </p>
      ) : null}
      <div className="mt-[18px] flex justify-end gap-2.5">
        <a
          href={`#${ITEMS_ANCHOR}`}
          className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
        >
          {t('invoices.openLedger')}
        </a>
        {/* Recompute rewrites a DRAFT total only — an ISSUED mismatch (frozen
            history, theoretically impossible) stays text-only. */}
        {inv.status === 'DRAFT' ? (
          <button
            type="button"
            disabled={recompute.isPending}
            onClick={() => {
              recompute.mutate();
            }}
            className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
          >
            {t('invoices.runRecompute')}
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <div>
      {breadcrumb}
      <div className="mb-5 flex items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-[28px] font-semibold tracking-[-0.01em] text-ink">
              {d.chain.name}
            </h1>
            <InvoiceStatusPill status={inv.status} />
          </div>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
            {/* The document number is data (locale-neutral), hence outside i18n. */}
            {invoiceNumber !== null ? `${invoiceNumber} · ` : ''}
            {t('invoices.statementMeta', {
              count: d.chain.venueCount,
              lastDay: periodLastDay(inv.period),
              period: formatPeriod(inv.period, i18n.language),
              pib: d.chain.pib,
            })}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-[7px]">
          {downloadButton}
          {headerAction}
          {downloadError ? (
            <span role="alert" className="text-[12.5px] text-danger-ink">
              {t('venues.actionError')}
            </span>
          ) : null}
        </div>
      </div>

      <section
        id={ITEMS_ANCHOR}
        className="overflow-hidden rounded-[20px] border border-border bg-surface"
      >
        <DataTable<KeyedLine>
          columns={columns}
          rows={rows}
          rowKey={(row) => row.key}
          emptyText={t('invoices.emptyFiltered')}
          cellPadding="px-[22px] py-3"
          headerCellPadding="px-[22px] py-[11px]"
          headerRowClassName="border-b border-border text-[10px]"
          rowClassName={({ line }) => (line.kind === 'CORRECTION' ? 'bg-danger-soft' : undefined)}
          trailingRow={
            <tr className="border-t border-border-strong bg-bg">
              <td className="px-[22px] py-4 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
                {t('invoices.grandTotal')}
              </td>
              <td colSpan={2} />
              <td className="px-[22px] py-4 text-right font-display text-2xl font-bold tabular-nums text-ink">
                {formatPrice(inv.total, i18n.language)}
              </td>
            </tr>
          }
        />
      </section>

      {controlBlock}

      {issueOpen ? (
        <IssueInvoiceDialog
          open
          target={dialogTarget}
          onOpenChange={() => {
            setIssueOpen(false);
          }}
        />
      ) : null}
      {paidOpen ? (
        <MarkPaidInvoiceDialog
          open
          target={dialogTarget}
          onOpenChange={() => {
            setPaidOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
