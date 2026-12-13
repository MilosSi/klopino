import { FEE_MODELS, INVOICE_STATUSES } from '@so/domain';
import { billingItems, invoices } from '@so/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

// ── Invoice & billing-item response DTOs ───────────────────────────────

// `total` is an integer column; drizzle-zod can infer it as Buffer in some
// versions — the override makes the type explicit and safe.
export const invoiceResponseSchema = createSelectSchema(invoices, {
  total: z.number().int(),
  period: z.string(),
  // Same drizzle-zod inference quirk as `total` — pin the wire type.
  number: z.string().nullable(),
}).pick({
  id: true,
  chainId: true,
  period: true,
  total: true,
  status: true,
  // Legal document number `SO-{redni}/{godina}` — null while DRAFT,
  // assigned atomically at issue, then frozen.
  number: true,
  issuedAt: true,
  paidAt: true,
});
export type InvoiceResponse = z.infer<typeof invoiceResponseSchema>;

// `amount` is an integer column; same override rationale as `total` above.
export const billingItemResponseSchema = createSelectSchema(billingItems, {
  amount: z.number().int(),
  period: z.string(),
}).pick({
  id: true,
  venueId: true,
  reservationId: true,
  type: true,
  amount: true,
  period: true,
});
export type BillingItemResponse = z.infer<typeof billingItemResponseSchema>;

// Query param for a venue/chain statement endpoint.
export const statementQuerySchema = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM'),
});
export type StatementQuery = z.infer<typeof statementQuerySchema>;

/**
 * The venue statement: booked items + the monthly fee the NEXT invoice
 * generation will add for this period (null when it will not — already booked,
 * past period, or the venue will not be billable). Computed server-side with
 * the SAME rule the real generation uses, so the owner's "koliko ću platiti"
 * always matches the invoice that arrives on the 1st.
 */
export const statementResponseSchema = z.object({
  items: z.array(billingItemResponseSchema),
  projectedMonthlyFee: z.number().int().nullable(),
});
export type StatementResponse = z.infer<typeof statementResponseSchema>;

// ── Admin „Fakture" ─────────────────────────────────────────────

const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');

/**
 * GET /admin/invoices query. All filters optional (the UI always drives
 * period; the API stays back-compatible without it). OVERDUE is deliberately
 * NOT filterable — the status stays unwired.
 */
export const adminInvoiceListQuerySchema = z.object({
  period: periodSchema.optional(),
  status: z.enum(INVOICE_STATUSES).exclude(['OVERDUE']).optional(),
  chainId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type AdminInvoiceListQuery = z.infer<typeof adminInvoiceListQuerySchema>;

/**
 * One admin list row — the stored invoice enriched with per-type aggregates
 * over its chain+period billing items. `bagCount` counts BAG_FEE +
 * DISPUTE_CORRECTION items (a correction IS a collected bag);
 * `correctionSum` sums the negative DISPUTE_CORRECTION_REVERSAL rows.
 * `dueAt` is server-derived (issuedAt + 15 days; null on DRAFT) — payment
 * terms are data, never client math.
 */
export const adminInvoiceItemSchema = invoiceResponseSchema.extend({
  chainName: z.string(),
  /** Live (not-deleted) venues of the chain at read time. */
  venueCount: z.number().int(),
  bagCount: z.number().int(),
  feeSum: z.number().int(),
  baseSum: z.number().int(),
  correctionSum: z.number().int(),
  dueAt: z.date().nullable(),
  /**
   * OPEN disputes across the chain's venues at read time. A correction
   * books into the period of RESOLUTION, so an unresolved dispute at issue time lands on a LATER invoice —
   * the issue dialog shows this as a reminder (never a block).
   */
  openDisputeCount: z.number().int().nonnegative(),
});
export type AdminInvoiceItem = z.infer<typeof adminInvoiceItemSchema>;

/**
 * GET /admin/invoices envelope: the page + aggregate `sums` over the WHOLE
 * filtered set (the „Ukupno" row) and `statusCounts` scoped to period/chainId
 * but never to the status filter (the pills must keep showing the other tabs).
 */
export const adminInvoiceListResponseSchema = z.object({
  items: z.array(adminInvoiceItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  sums: z.object({
    bagCount: z.number().int(),
    feeSum: z.number().int(),
    baseSum: z.number().int(),
    correctionSum: z.number().int(),
    totalSum: z.number().int(),
  }),
  statusCounts: z.object({
    DRAFT: z.number().int(),
    ISSUED: z.number().int(),
    PAID: z.number().int(),
  }),
});
export type AdminInvoiceListResponse = z.infer<typeof adminInvoiceListResponseSchema>;

// ── Admin current-period projection ────────────────────────────

/**
 * GET /admin/invoices/projection query. Only the CURRENT billing period is
 * meaningful in the UI, but any well-formed period is answered (harmless
 * admin-only read over booked items + billable venues).
 */
export const adminInvoiceProjectionQuerySchema = z.object({
  period: periodSchema,
});
export type AdminInvoiceProjectionQuery = z.infer<typeof adminInvoiceProjectionQuerySchema>;

const adminInvoiceProjectionSumsSchema = z.object({
  bagCount: z.number().int(),
  feeSum: z.number().int(),
  projectedBaseSum: z.number().int(),
  correctionSum: z.number().int(),
  projectedTotal: z.number().int(),
});

/**
 * One live per-chain projection row: booked aggregates (same per-type FILTER
 * definitions as the list) + `projectedBaseSum` — the monthly fee the NEXT
 * generation will book, summed over the chain's billable venues with the
 * period's resolved pricing. `projectedTotal = feeSum + projectedBaseSum +
 * correctionSum` (corrections are negative).
 */
export const adminInvoiceProjectionItemSchema = adminInvoiceProjectionSumsSchema.extend({
  chainId: z.uuid(),
  chainName: z.string(),
  /** Billable venues of the chain for this period (not the live-venue count). */
  venueCount: z.number().int(),
});
export type AdminInvoiceProjectionItem = z.infer<typeof adminInvoiceProjectionItemSchema>;

/**
 * GET /admin/invoices/projection — the live current-month projection per chain
 * („koliko novca mogu da očekujem"). A pure read: never an invoice, nothing
 * written. Chains with ≥1 billable venue OR ≥1 booked item are included;
 * soft-deleted chains are not.
 */
export const adminInvoiceProjectionSchema = z.object({
  period: z.string(),
  items: z.array(adminInvoiceProjectionItemSchema),
  sums: adminInvoiceProjectionSumsSchema,
  computedAt: z.date(),
});
export type AdminInvoiceProjection = z.infer<typeof adminInvoiceProjectionSchema>;

/** BAG_FEE + DISPUTE_CORRECTION grouped per venue; unitFee null when the average is not integral. */
export const adminStatementBagsLineSchema = z.object({
  kind: z.literal('BAGS'),
  venueId: z.uuid(),
  venueName: z.string(),
  count: z.number().int(),
  unitFee: z.number().int().nullable(),
  amount: z.number().int(),
  /** The period's bag-fee model; PERCENT prints `15 %` in the unit column. */
  feeModel: z.enum(FEE_MODELS),
  percentBp: z.number().int().nullable(),
});

/** All MONTHLY_FEE items rolled into one row. */
export const adminStatementMonthlyLineSchema = z.object({
  kind: z.literal('MONTHLY'),
  venueCount: z.number().int(),
  unitFee: z.number().int().nullable(),
  amount: z.number().int(),
});

/**
 * One row per DISPUTE_CORRECTION_REVERSAL item (storno). `disputeCode` is the
 * SP- display code of the dispute behind the reversal; label OTHER when the
 * reservation/dispute link is gone (reservationId nulled by a hard cascade).
 */
export const adminStatementCorrectionLineSchema = z.object({
  kind: z.literal('CORRECTION'),
  amount: z.number().int(),
  reservationCode: z.string().nullable(),
  disputeCode: z.string().nullable(),
  label: z.enum(['DISPUTE', 'OTHER']),
});

export const adminStatementLineSchema = z.discriminatedUnion('kind', [
  adminStatementBagsLineSchema,
  adminStatementMonthlyLineSchema,
  adminStatementCorrectionLineSchema,
]);
export type AdminStatementLine = z.infer<typeof adminStatementLineSchema>;

/**
 * GET /admin/invoices/:id/statement — the chain-scoped projection with the
 * control block: `recomputed` re-runs the SAME sum the generation uses, so
 * `matches: false` is a visible red flag, never a silent drift.
 */
export const adminInvoiceStatementSchema = z.object({
  invoice: adminInvoiceItemSchema,
  chain: z.object({
    id: z.uuid(),
    name: z.string(),
    pib: z.string(),
    /** Matični broj — the PDF's „Kupac" block needs it. */
    registrationNumber: z.string(),
    venueCount: z.number().int(),
  }),
  lines: z.array(adminStatementLineSchema),
  control: z.object({
    stored: z.number().int(),
    recomputed: z.number().int(),
    matches: z.boolean(),
    computedAt: z.date(),
  }),
});
export type AdminInvoiceStatement = z.infer<typeof adminInvoiceStatementSchema>;
