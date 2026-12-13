import { PinoLogger } from 'nestjs-pino';
import { EmailService } from './email.service';
import {
  EmailError,
  maskEmail,
  type EmailMessage,
  type EmailProvider,
} from './email.types';

class FakeProvider implements EmailProvider {
  sent: EmailMessage[] = [];
  fail = false;
  async send(msg: EmailMessage): Promise<void> {
    if (this.fail) throw new Error('smtp down');
    this.sent.push(msg);
  }
}

interface LogCall {
  payload: Record<string, unknown>;
  message: string;
}

function recordingLogger(): {
  logger: PinoLogger;
  infos: LogCall[];
  errors: LogCall[];
} {
  const infos: LogCall[] = [];
  const errors: LogCall[] = [];
  const logger = {
    setContext: () => undefined,
    info: (payload: Record<string, unknown>, message: string) =>
      infos.push({ payload, message }),
    error: (payload: Record<string, unknown>, message: string) =>
      errors.push({ payload, message }),
  } as unknown as PinoLogger;
  return { logger, infos, errors };
}

describe('maskEmail', () => {
  it('keeps the first local char and the domain', () => {
    expect(maskEmail('jane.doe@example.com')).toBe('j•••@example.com');
  });
  it('fully masks a value with no @', () => {
    expect(maskEmail('not-an-email')).toBe('••••');
  });
});

describe('EmailService', () => {
  const msg: EmailMessage = {
    to: 'jane.doe@example.com',
    subject: 'Dobro došli',
    text: 'Tajna sadržina',
  };

  it('delegates to the provider', async () => {
    const provider = new FakeProvider();
    const svc = new EmailService(provider, recordingLogger().logger);
    await svc.send(msg);
    expect(provider.sent).toEqual([msg]);
  });

  it('logs latency + masked recipient but NEVER the subject or body', async () => {
    const { logger, infos } = recordingLogger();
    const svc = new EmailService(new FakeProvider(), logger);

    await svc.send(msg);

    expect(infos).toHaveLength(1);
    const [log] = infos;
    expect(log?.payload.to).toBe('j•••@example.com');
    expect(typeof log?.payload.latencyMs).toBe('number');
    const serialized = JSON.stringify(infos);
    expect(serialized).not.toContain('Tajna sadržina');
    expect(serialized).not.toContain('Dobro došli');
  });

  it('maps a provider failure to a typed EmailError', async () => {
    const provider = new FakeProvider();
    provider.fail = true;
    const { logger, errors } = recordingLogger();
    const svc = new EmailService(provider, logger);

    await expect(svc.send(msg)).rejects.toBeInstanceOf(EmailError);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.payload.to).toBe('j•••@example.com');
  });
});
