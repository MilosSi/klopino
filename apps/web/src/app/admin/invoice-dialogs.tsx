import type { AdminInvoiceItem } from '@so/contracts';
import type { ComponentProps } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useIssueInvoice, useMarkInvoicePaid } from '../../lib/admin-invoices';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatPrice } from '../../lib/format';
import { formatPeriod } from '../../lib/invoice-format';
import { Badge } from '../../ui/badge';
import { Dialog } from '../../ui/dialog';

type InvoiceStatusValue = AdminInvoiceItem['status'];

/**
 * Status pill semantics for the list and statement: Nacrt is
 * the bordered neutral chip, Izdata the honey/accent one, Plaćena success.
 * OVERDUE is unwired in this slice (no cron sets it) but the map stays
 * exhaustive so a future status change breaks compilation here.
 */
const PILL_TONE: Record<InvoiceStatusValue, ComponentProps<typeof Badge>['tone']> = {
  DRAFT: 'neutral',
  ISSUED: 'accent',
  PAID: 'success',
  OVERDUE: 'danger',
};

export function InvoiceStatusPill({ status }: { status: InvoiceStatusValue }) {
  const { t } = useTranslation('admin');
  return (
    <Badge
      tone={PILL_TONE[status]}
      className={cn(
        'py-[3px] font-semibold tracking-normal',
        status === 'DRAFT' && 'border border-border-strong',
      )}
    >
      {t(`invoiceStatus.${status}`)}
    </Badge>
  );
}

/** What both confirm dialogs need — a list row and the statement both carry it. */
export interface InvoiceDialogTarget {
  id: string;
  chainName: string;
  period: string;
  total: number;
  /** OPEN disputes on the chain — the issue-time reminder. */
  openDisputeCount: number;
}

function invoiceErrorText(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVOICE_TOTAL_MISMATCH') return t('invoices.errMismatch');
    if (error.code === 'INVOICE_NOT_DRAFT') return t('invoices.errNotDraft');
  }
  return t('venues.actionError');
}

function DialogSub({ target, language }: { target: InvoiceDialogTarget; language: string }) {
  return (
    <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
      {`${target.chainName} · `}
      <span className="font-display font-bold text-ink tabular-nums">
        {formatPrice(target.total, language)}
      </span>
    </p>
  );
}

const CANCEL_CLASS =
  'rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted';
const CONFIRM_CLASS =
  'rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50';

/**
 * Modal · Izdaj fakturu (no PDF in
 * MVP; the due DATE is server data, so the copy states the 15-day term without
 * pre-computing it client-side). A 409 INVOICE_TOTAL_MISMATCH renders inline —
 * the settle-time refetch surfaces the failing control row behind the modal.
 */
export function IssueInvoiceDialog({
  open,
  target,
  onOpenChange,
}: {
  open: boolean;
  target: InvoiceDialogTarget;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const issue = useIssueInvoice(target.id);
  const close = () => {
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={t('invoices.issueTitle', { period: formatPeriod(target.period, i18n.language) })}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[508px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      <DialogSub target={target} language={i18n.language} />
      <div className="flex flex-col gap-[9px] rounded-[14px] border border-border bg-bg px-4 py-3.5 text-[13.5px] text-ink">
        <div className="flex gap-[9px]">
          <span className="text-muted">•</span>
          <span>
            {/* Corrections book into the period open at RESOLUTION time — a
                server-side rule; the copy never pre-computes a period here. */}
            <Trans t={t} i18nKey="invoices.issueRow1" components={{ b: <b /> }} />
          </span>
        </div>
        <div className="flex gap-[9px]">
          <span className="text-muted">•</span>
          <span>{t('invoices.issueRow2')}</span>
        </div>
        <div className="flex gap-[9px]">
          <span className="text-muted">•</span>
          <span>
            <Trans t={t} i18nKey="invoices.issueRow3" components={{ b: <b /> }} />
          </span>
        </div>
      </div>
      {/* A correction books into the
          month of RESOLUTION, so an unresolved dispute at issue time lands on
          the NEXT invoice. Always remind; with open disputes also show the
          count. A reminder only — issuing is deliberately never blocked. */}
      <p className="mt-3 text-[13px] leading-[1.5] text-muted">
        {t('invoices.issueDisputeReminder')}
      </p>
      {target.openDisputeCount > 0 ? (
        <p className="mt-1.5 text-[13.5px] font-semibold text-warning-ink">
          {t('invoices.issueOpenDisputes', { count: target.openDisputeCount })}
        </p>
      ) : null}
      {issue.isError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {invoiceErrorText(issue.error, t)}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2.5">
        <button type="button" onClick={close} className={CANCEL_CLASS}>
          {t('venues.cancel')}
        </button>
        <button
          type="button"
          disabled={issue.isPending}
          onClick={() => {
            issue.mutate(undefined, { onSuccess: close });
          }}
          className={CONFIRM_CLASS}
        >
          {t('invoices.actionIssue')}
        </button>
      </div>
    </Dialog>
  );
}

/** Small non-danger confirm shared by the list action and the statement header. */
export function MarkPaidInvoiceDialog({
  open,
  target,
  onOpenChange,
}: {
  open: boolean;
  target: InvoiceDialogTarget;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const markPaid = useMarkInvoicePaid(target.id);
  const close = () => {
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={t('invoices.markPaidTitle')}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[420px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      <DialogSub target={target} language={i18n.language} />
      {markPaid.isError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {invoiceErrorText(markPaid.error, t)}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2.5">
        <button type="button" onClick={close} className={CANCEL_CLASS}>
          {t('venues.cancel')}
        </button>
        <button
          type="button"
          disabled={markPaid.isPending}
          onClick={() => {
            markPaid.mutate(undefined, { onSuccess: close });
          }}
          className={CONFIRM_CLASS}
        >
          {t('invoices.actionMarkPaid')}
        </button>
      </div>
    </Dialog>
  );
}
