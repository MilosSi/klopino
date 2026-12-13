/**
 * The mailer failed while sending the partner-lead notification. A
 * genuine internal failure (500) — the visitor's submission was valid, this is
 * never the client's fault. `cause` carries the underlying provider/EmailError
 * for server-side log correlation only; DomainExceptionFilter maps this to the
 * stable `{ code: 'PARTNER_LEAD_MAIL_FAILED' }` body and never forwards the
 * message, cause, or stack to the client (same contract as every other
 * OFFER_TEMPLATE_EXISTS-style single-reason error in this codebase).
 */
export class PartnerLeadMailError extends Error {
  readonly code = 'PARTNER_LEAD_MAIL_FAILED';
  constructor(options?: { cause?: unknown }) {
    super('failed to send the partner-lead notification', options);
    this.name = 'PartnerLeadMailError';
  }
}
