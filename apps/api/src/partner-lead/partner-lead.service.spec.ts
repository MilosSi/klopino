import type { ConfigService } from '@nestjs/config';
import type { PartnerLeadInput } from '@so/contracts';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import type { EmailService } from '../infra/email/email.service';
import { EmailError, type EmailMessage } from '../infra/email/email.types';
import { PartnerLeadMailError } from './partner-lead.errors';
import { PartnerLeadService } from './partner-lead.service';

const valid: PartnerLeadInput = {
  venueName: 'Pekara Ogled',
  contactName: 'Ana Anić',
  email: 'ana@primer.test',
  phone: '+381601234567',
  venueType: 'BAKERY',
  venueCount: 2,
  address: 'Cara Dušana 12, Beograd',
  message: 'Uglavnom kifle i burek.',
};

/** Same recording-logger shape as storage.service.spec.ts. */
interface LogCall {
  payload: Record<string, unknown>;
  message: string;
}

function recordingLogger(): {
  logger: PinoLogger;
  infos: LogCall[];
  warns: LogCall[];
  errors: LogCall[];
} {
  const infos: LogCall[] = [];
  const warns: LogCall[] = [];
  const errors: LogCall[] = [];
  const logger = {
    setContext: () => undefined,
    info: (payload: Record<string, unknown>, message: string) =>
      infos.push({ payload, message }),
    warn: (payload: Record<string, unknown>, message: string) =>
      warns.push({ payload, message }),
    error: (payload: Record<string, unknown>, message: string) =>
      errors.push({ payload, message }),
  } as unknown as PinoLogger;
  return { logger, infos, warns, errors };
}

class RecordingEmail {
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<void> {
    this.sent.push(msg);
  }
}

/** Simulates a provider outage — EmailService.send() rethrows as EmailError. */
class FailingEmail {
  async send(_msg: EmailMessage): Promise<void> {
    throw new EmailError('SEND_FAILED', { cause: new Error('smtp timeout') });
  }
}

function fakeConfig(
  partnerLeadEmail = 'partneri@klopino.example',
): ConfigService<Env, true> {
  return {
    get: (_key: string) => partnerLeadEmail,
  } as unknown as ConfigService<Env, true>;
}

describe('PartnerLeadService', () => {
  it('mails the configured inbox with every field on a valid submission', async () => {
    const email = new RecordingEmail();
    const svc = new PartnerLeadService(
      email as unknown as EmailService,
      fakeConfig(),
      recordingLogger().logger,
    );

    const result = await svc.submit(valid);

    expect(result).toEqual({ ok: true });
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]?.to).toBe('partneri@klopino.example');
    expect(email.sent[0]?.text).toContain('Pekara Ogled');
  });

  it('honeypot filled: drops the submission silently (no mail, warn logged)', async () => {
    const email = new RecordingEmail();
    const { logger, warns } = recordingLogger();
    const svc = new PartnerLeadService(
      email as unknown as EmailService,
      fakeConfig(),
      logger,
    );

    const result = await svc.submit({
      ...valid,
      website: 'http://spam.example',
    });

    expect(result).toEqual({ ok: true });
    expect(email.sent).toHaveLength(0);
    expect(warns).toHaveLength(1);
    expect(warns[0]?.payload.action).toBe('PARTNER_LEAD_HONEYPOT');
  });

  // Regression: a schema-legal 5-9 char phone (min 5 per partnerLeadInputSchema)
  // must never be partially revealed in the log payload. The shared maskPhone
  // (common/mask-phone.ts) collapses anything <= 7 chars to solid bullets.
  it('fully masks a short (schema-legal but sub-8-char) phone in the log payload — never partially reveals it', async () => {
    const email = new RecordingEmail();
    const { logger, infos } = recordingLogger();
    const svc = new PartnerLeadService(
      email as unknown as EmailService,
      fakeConfig(),
      logger,
    );

    await svc.submit({ ...valid, phone: '12345' });

    expect(infos).toHaveLength(1);
    expect(infos[0]?.payload.phoneMasked).toBe('•••••');
    // No raw digit run from the phone anywhere in the logged payload.
    expect(JSON.stringify(infos)).not.toContain('12345');
  });

  describe('mailer failure', () => {
    it('throws the typed PartnerLeadMailError (never the raw EmailError) when the mailer fails', async () => {
      const { logger } = recordingLogger();
      const svc = new PartnerLeadService(
        new FailingEmail() as unknown as EmailService,
        fakeConfig(),
        logger,
      );

      await expect(svc.submit(valid)).rejects.toBeInstanceOf(
        PartnerLeadMailError,
      );
      await expect(svc.submit(valid)).rejects.toMatchObject({
        code: 'PARTNER_LEAD_MAIL_FAILED',
      });
    });

    it('logs an error with masked fields only — no raw email/phone/address/message', async () => {
      const { logger, errors } = recordingLogger();
      const svc = new PartnerLeadService(
        new FailingEmail() as unknown as EmailService,
        fakeConfig(),
        logger,
      );

      await expect(svc.submit(valid)).rejects.toBeInstanceOf(
        PartnerLeadMailError,
      );

      expect(errors).toHaveLength(1);
      expect(errors[0]?.payload.action).toBe('PARTNER_LEAD_MAIL_FAILED');
      expect(errors[0]?.payload.emailMasked).toBe('a•••@primer.test');
      expect(errors[0]?.payload.phoneMasked).toBe('+3816•••••67');
      const serialized = JSON.stringify(errors);
      expect(serialized).not.toContain(valid.email);
      expect(serialized).not.toContain(valid.phone);
      expect(serialized).not.toContain(valid.address);
      expect(serialized).not.toContain(valid.message);
      // The underlying provider error/cause must not leak into the log either.
      expect(serialized).not.toContain('smtp timeout');
    });
  });
});
