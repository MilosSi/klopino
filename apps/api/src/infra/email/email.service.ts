import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
  EMAIL_PROVIDER,
  EmailError,
  maskEmail,
  type EmailMessage,
  type EmailProvider,
} from './email.types';

/**
 * Stable consumer surface for email. Delegates to the env-selected provider and
 * centralizes latency logging + PII safety — only a masked recipient is logged,
 * never the subject or body. Swapping mock↔smtp never touches a caller.
 */
@Injectable()
export class EmailService {
  constructor(
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(EmailService.name);
  }

  async send(msg: EmailMessage): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.provider.send(msg);
      this.logger.info(
        { to: maskEmail(msg.to), latencyMs: Date.now() - startedAt },
        'email sent',
      );
    } catch (cause) {
      this.logger.error({ to: maskEmail(msg.to) }, 'email send failed');
      throw new EmailError('SEND_FAILED', { cause });
    }
  }
}
