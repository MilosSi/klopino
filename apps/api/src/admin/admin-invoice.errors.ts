export type InvoiceAdminReason = 'TOTAL_MISMATCH' | 'NOT_DRAFT';

/**
 * Admin-side invoice failures — all state conflicts (409).
 * TOTAL_MISMATCH: the issue guard found stored ≠ recomputed — the invoice
 * stays DRAFT and untouched; the admin resolves via the explicit recompute
 * endpoint (the guard never silently rewrites money).
 * NOT_DRAFT: recompute on an ISSUED/PAID invoice — issued history is frozen.
 */
export class InvoiceAdminError extends Error {
  readonly code: string;
  constructor(readonly reason: InvoiceAdminReason) {
    super(`Invoice admin failure: ${reason}`);
    this.name = 'InvoiceAdminError';
    this.code = `INVOICE_${reason}`;
  }
}
