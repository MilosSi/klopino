/** DI token for the swappable email backend (mock | smtp). */
export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

/** One file attached to a message (the issued-invoice PDF). */
export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: EmailAttachment[];
}

/**
 * Pure transport: send one message. Concrete providers (mock, smtp) implement
 * this; consumers go through EmailService, never this directly.
 */
export interface EmailProvider {
  send(msg: EmailMessage): Promise<void>;
}

export type EmailErrorReason = 'SEND_FAILED';

/** Typed failure so a consumer maps it to a stable code (no provider leak). */
export class EmailError extends Error {
  readonly code: string;
  constructor(
    readonly reason: EmailErrorReason,
    options?: { cause?: unknown },
  ) {
    super(`Email failure: ${reason}`, options);
    this.name = 'EmailError';
    this.code = `EMAIL_${reason}`;
  }
}

/**
 * For anonymous flows that must answer identically whether or not the mail
 * went out (sign-up, resend verification, forgot password): an SMTP outage
 * must not strand a half-finished request or reveal which addresses have
 * accounts through a different status. EmailService.send already logged the
 * failure; this records the business context and continues.
 */
export async function deliverOrContinue(
  send: () => Promise<void>,
  onUndelivered: () => void,
): Promise<void> {
  try {
    await send();
  } catch (error) {
    if (!(error instanceof EmailError)) throw error;
    onUndelivered();
  }
}

/** Mask an address for logs: keep the first local char and the full domain. */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return '••••';
  return `${email[0]}•••${email.slice(at)}`;
}
