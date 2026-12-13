import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { createEmailProvider } from './email.module';
import { MockEmailProvider } from './providers/mock-email.provider';
import { SmtpEmailProvider } from './providers/smtp-email.provider';

function fakeConfig(values: Partial<Env>): ConfigService<Env, true> {
  return {
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>;
}

const BASE: Partial<Env> = {
  SMTP_HOST: 'localhost',
  SMTP_PORT: 1025,
  SMTP_SECURE: false,
  EMAIL_FROM: 'Klopino <no-reply@klopino.example>',
};

describe('createEmailProvider', () => {
  it('returns the mock provider when EMAIL_PROVIDER=mock', () => {
    const provider = createEmailProvider(
      fakeConfig({ ...BASE, EMAIL_PROVIDER: 'mock' }),
    );
    expect(provider).toBeInstanceOf(MockEmailProvider);
  });

  it('returns the SMTP provider when EMAIL_PROVIDER=smtp', () => {
    const provider = createEmailProvider(
      fakeConfig({ ...BASE, EMAIL_PROVIDER: 'smtp' }),
    );
    expect(provider).toBeInstanceOf(SmtpEmailProvider);
  });
});
