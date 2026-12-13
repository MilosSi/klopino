// Pure billing helpers. Money is integer minor units; per-chain prices live in
// the database (chains / chain_pricing), never here, so a price change is a
// data change, not a code release. Names are currency-neutral.

import { belgradeDateISO } from './time';

// A billing period is a Belgrade calendar month, `YYYY-MM`. Invoices are
// Serbian accounting documents, so a bag collected at 00:30 local time on the
// 1st belongs to the new month even though UTC is still on the previous day.
// The string form sorts chronologically, which the pricing lookup relies on.

/** The billing period (`YYYY-MM`, Belgrade calendar month) an instant falls in. */
export function billingPeriodOf(instant: Date): string {
  return belgradeDateISO(instant).slice(0, 7);
}

function shiftPeriod(period: string, months: number): string {
  const [year, month] = period.split('-').map(Number);
  if (year === undefined || month === undefined) {
    throw new Error(`invalid billing period "${period}"`);
  }
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * The period after the one `instant` falls in. A pricing change made by an
 * admin applies from here — never to the month that is already running.
 */
export function nextBillingPeriod(instant: Date): string {
  return shiftPeriod(billingPeriodOf(instant), 1);
}

/**
 * The period before the one `instant` falls in: what the monthly invoice run
 * closes when it fires at 00:00 Belgrade time on the 1st.
 */
export function previousBillingPeriod(instant: Date): string {
  return shiftPeriod(billingPeriodOf(instant), -1);
}

/** Chronological order of two `YYYY-MM` periods. */
export function isPeriodBefore(a: string, b: string): boolean {
  return a < b;
}

/** Payment terms: rok plaćanja = issuedAt + 15 days. */
const INVOICE_PAYMENT_TERM_DAYS = 15;

/**
 * When an issued invoice is due — `issuedAt + 15 days` (UTC millisecond
 * arithmetic, so month/year boundaries roll naturally). Null until issued:
 * a DRAFT has no payment deadline. The API sends this as data (dueAt) so no
 * client ever re-derives payment terms.
 */
export function invoiceDueAt(issuedAt: Date | null): Date | null {
  if (issuedAt === null) return null;
  return new Date(issuedAt.getTime() + INVOICE_PAYMENT_TERM_DAYS * 86_400_000);
}

// ── Invoice number (`SO-{redni}/{godina}`) ────────────────────────────
//
// The legal document number: a per-year sequence assigned ATOMICALLY at issue
// (DRAFT rows have none). Uniqueness is enforced by the DB (unique index +
// retry in the issue transaction); these helpers only format/parse.

const INVOICE_NUMBER_PREFIX = 'SO';
const INVOICE_NUMBER_RE = /^SO-(\d+)\/(\d{4})$/;

/** `SO-{seq}/{year}` — e.g. `SO-17/2026`. Seq must be a positive integer. */
export function formatInvoiceNumber(seq: number, year: number): string {
  if (!Number.isInteger(seq) || seq < 1) {
    throw new Error(`invoice number sequence must be a positive integer, got ${seq}`);
  }
  return `${INVOICE_NUMBER_PREFIX}-${seq}/${year}`;
}

/**
 * The calendar year an issuance belongs to — in Europe/Belgrade local time,
 * because the number is a Serbian accounting document (an invoice issued at
 * 00:30 local on Jan 1 belongs to the new year's sequence even though UTC is
 * still Dec 31). Deadline math elsewhere stays UTC; this is bookkeeping, not
 * a deadline.
 */
export function invoiceNumberYearOf(issuedAt: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Belgrade',
      year: 'numeric',
    }).format(issuedAt),
  );
}

/** The sequence part of a `SO-{seq}/{year}` number, or null when malformed. */
export function parseInvoiceNumberSeq(number: string): number | null {
  const match = INVOICE_NUMBER_RE.exec(number);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/**
 * The year part of a `SO-{seq}/{year}` number, or null when malformed. Lets a
 * numeric payment reference be derived purely from the frozen document number
 * (no second date input), so slip and QR stay reproducible from the invoice.
 */
export function parseInvoiceNumberYear(number: string): number | null {
  const match = INVOICE_NUMBER_RE.exec(number);
  return match?.[2] === undefined ? null : Number(match[2]);
}
