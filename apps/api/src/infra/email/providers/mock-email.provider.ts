import type { EmailMessage, EmailProvider } from '../email.types';

/**
 * Dev/test provider: a no-op transport (no SMTP). Observability lives in
 * EmailService, so this stays pure and never logs the subject/body.
 */
export class MockEmailProvider implements EmailProvider {
  async send(_msg: EmailMessage): Promise<void> {
    // intentionally does nothing
  }
}
