import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { EmailService } from './email.service';
import { EMAIL_PROVIDER, type EmailProvider } from './email.types';
import { MockEmailProvider } from './providers/mock-email.provider';
import { SmtpEmailProvider } from './providers/smtp-email.provider';

/**
 * Env → provider. Adding a backend (e.g. a Mailgun HTTP-API provider) = a new
 * enum value in `Env['EMAIL_PROVIDER']` (which makes this record fail to
 * typecheck until covered) + a line here. No caller changes.
 */
const REGISTRY: Record<
  Env['EMAIL_PROVIDER'],
  (config: ConfigService<Env, true>) => EmailProvider
> = {
  mock: () => new MockEmailProvider(),
  smtp: (config) =>
    new SmtpEmailProvider({
      host: config.get('SMTP_HOST', { infer: true }),
      port: config.get('SMTP_PORT', { infer: true }),
      secure: config.get('SMTP_SECURE', { infer: true }),
      requireTls: config.get('SMTP_REQUIRE_TLS', { infer: true }),
      user: config.get('SMTP_USER', { infer: true }),
      pass: config.get('SMTP_PASS', { infer: true }),
      from: config.get('EMAIL_FROM', { infer: true }),
    }),
};

export function createEmailProvider(
  config: ConfigService<Env, true>,
): EmailProvider {
  return REGISTRY[config.get('EMAIL_PROVIDER', { infer: true })](config);
}

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_PROVIDER,
      inject: [ConfigService],
      useFactory: createEmailProvider,
    },
    EmailService,
  ],
  // Export the token too so e2e suites can `.overrideProvider(EMAIL_PROVIDER)`.
  exports: [EmailService, EMAIL_PROVIDER],
})
export class EmailModule {}
