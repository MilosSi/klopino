import nodemailer, { type Transporter } from 'nodemailer';
import type { EmailMessage, EmailProvider } from '../email.types';

export interface SmtpEmailConfig {
  host: string;
  port: number;
  /** TLS on connect. Mailpit: false; Mailgun (465): true. */
  secure: boolean;
  /** With secure=false: require STARTTLS or fail (never plain-text auth). */
  requireTls?: boolean;
  user?: string;
  pass?: string;
  /** RFC 5322 From header applied to every message. */
  from: string;
}

/**
 * SMTP provider via nodemailer: Mailpit locally (no auth), Mailgun SMTP on prod
 * (host/port/auth from env). A Mailgun HTTP-API provider would be a separate
 * drop-in implementing EmailProvider — SMTP covers both today.
 */
export class SmtpEmailProvider implements EmailProvider {
  private readonly transport: Transporter;

  constructor(private readonly config: SmtpEmailConfig) {
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: config.requireTls ?? false,
      auth: config.user ? { user: config.user, pass: config.pass } : undefined,
    });
  }

  async send(msg: EmailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.config.from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
      // Same field names nodemailer expects — a structural passthrough.
      attachments: msg.attachments,
    });
  }
}
