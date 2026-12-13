import type { BillingItemResponse, BillingItemType, InvoiceResponse } from '@so/contracts';
import { BILLING_ITEM_TYPES } from '@so/contracts';

export type InvoiceSortKey = 'period' | 'total' | 'issuedAt' | 'paidAt';

/**
 * Sort invoices by any meaningful column. Missing dates (a DRAFT has no
 * issuedAt, an unpaid invoice no paidAt) sort LAST in both directions — "no
 * value yet" is never "smallest".
 */
export function sortInvoices(
  rows: readonly InvoiceResponse[],
  key: InvoiceSortKey,
  desc: boolean,
): InvoiceResponse[] {
  const valueOf = (row: InvoiceResponse): string | number | null => {
    if (key === 'period') return row.period;
    if (key === 'total') return row.total;
    return row[key]?.getTime() ?? null;
  };
  return [...rows].sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const cmp = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
    return desc ? -cmp : cmp;
  });
}

// Pagination moved to the shared lib once a second table needed it (Zaposleni).
export { paginate } from '../../../lib/paginate';

export interface TypeLine {
  readonly count: number;
  readonly amount: number;
}

export interface StatementSummary {
  readonly total: number;
  readonly byType: Record<BillingItemType, TypeLine>;
}

/**
 * One line per billing type (a 100-bag month needs a sum, not a
 * 100-row table). The grand total is reproducible from reservations by
 * Construction — this only presents it.
 */
export function aggregateStatement(items: readonly BillingItemResponse[]): StatementSummary {
  const byType = Object.fromEntries(
    BILLING_ITEM_TYPES.map((type) => [type, { count: 0, amount: 0 }]),
  ) as Record<BillingItemType, { count: number; amount: number }>;
  let total = 0;
  for (const row of items) {
    byType[row.type].count += 1;
    byType[row.type].amount += row.amount;
    total += row.amount;
  }
  return { total, byType };
}

// Period helpers moved to the shared lib once the admin Fakture pages became
// Their second consumer — re-exported so venue imports keep working.
export { formatPeriod, recentPeriods } from '../../../lib/invoice-format';

/**
 * CSV for Excel in decimal-comma locales (sr): semicolon separator, CRLF rows,
 * UTF-8 BOM so Excel decodes č/ć/š on double-click. Values are quoted only
 * when they contain a separator, quote or newline.
 */
export function toCsv(rows: readonly (readonly (string | number)[])[]): string {
  const escape = (value: string | number): string => {
    const text = String(value);
    return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const body = rows.map((row) => row.map(escape).join(';')).join('\r\n');
  return `\uFEFF${body}`;
}
