export type InvoicePdfReason = 'NOT_ISSUED' | 'ISSUER_NOT_CONFIGURED';

/**
 * PDF download failures — state conflicts (409).
 * NOT_ISSUED: a DRAFT (or an issued row without a number — a legacy data
 * anomaly) has no legal document to download.
 * ISSUER_NOT_CONFIGURED: the INVOICE_ISSUER_* env block is incomplete — legal
 * in dev (mail then goes without the PDF too), impossible in production
 * (env boot guard).
 */
export class InvoicePdfError extends Error {
  readonly code: string;
  constructor(readonly reason: InvoicePdfReason) {
    super(`Invoice PDF failure: ${reason}`);
    this.name = 'InvoicePdfError';
    this.code = `INVOICE_${reason}`;
  }
}
