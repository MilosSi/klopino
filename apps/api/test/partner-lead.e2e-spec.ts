import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import {
  EMAIL_PROVIDER,
  type EmailMessage,
  type EmailProvider,
} from './../src/infra/email/email.types';

/** Captures every email the app sends (same double as onboarding.e2e-spec.ts). */
class CapturingEmail implements EmailProvider {
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<void> {
    this.sent.push(msg);
  }
  reset(): void {
    this.sent = [];
  }
}

const valid = {
  venueName: 'Pekara Ogled',
  contactName: 'Ana Anić',
  email: 'ana@primer.test',
  phone: '+381601234567',
  venueType: 'BAKERY',
  venueCount: 2,
  address: 'Cara Dušana 12, Beograd',
  message: 'Uglavnom kifle i burek.',
};

describe('POST /public/partner-lead — validation + happy path (e2e, DB-free)', () => {
  let app: NestExpressApplication;
  const email = new CapturingEmail();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Bypass the per-route throttle here — rate limiting has its own
      // dedicated describe block below with a fresh, unbypassed storage.
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: async () => ({
          totalHits: 0,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(EMAIL_PROVIDER)
      .useValue(email)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => email.reset());

  it('400 when venueName is missing', async () => {
    const { venueName: _drop, ...body } = valid;
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send(body);
    expect(res.status).toBe(400);
  });

  it('400 when venueName is empty', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send({ ...valid, venueName: '' });
    expect(res.status).toBe(400);
  });

  it('400 on a malformed email', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send({ ...valid, email: 'not-an-email' });
    expect(res.status).toBe(400);
  });

  it('400 on an unknown venueType', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send({ ...valid, venueType: 'FOOD_TRUCK' });
    expect(res.status).toBe(400);
  });

  it('400 when venueCount is 0', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send({ ...valid, venueCount: 0 });
    expect(res.status).toBe(400);
  });

  it('happy path: 2xx, mails the configured partner-lead inbox, and the mailer is called exactly once', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send(valid);
    expect(res.status).toBeGreaterThanOrEqual(200);
    expect(res.status).toBeLessThan(300);
    expect(res.body).toEqual({ ok: true });
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]?.to).toBe('partneri@klopino.example');
    expect(email.sent[0]?.subject).toContain('Nova prijava lokala');
    // Every submitted field reaches the ops inbox.
    expect(email.sent[0]?.text).toContain('Pekara Ogled');
    expect(email.sent[0]?.text).toContain('Ana Anić');
    expect(email.sent[0]?.text).toContain('+381601234567');
  });

  it('honeypot filled: 2xx but the mailer is NOT called', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send({ ...valid, website: 'http://spam.example' });
    expect(res.status).toBeGreaterThanOrEqual(200);
    expect(res.status).toBeLessThan(300);
    expect(res.body).toEqual({ ok: true });
    expect(email.sent).toHaveLength(0);
  });

  it('honeypot empty string: treated as a real submission, mailer IS called', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send({ ...valid, website: '' });
    expect(res.status).toBeGreaterThanOrEqual(200);
    expect(res.status).toBeLessThan(300);
    expect(email.sent).toHaveLength(1);
  });
});

/** Simulates a total mailer outage — any throw from the provider, not just EmailError. */
class ThrowingEmail implements EmailProvider {
  async send(_msg: EmailMessage): Promise<void> {
    throw new Error('smtp connection refused');
  }
}

describe('POST /public/partner-lead — mailer failure (e2e, DB-free)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: async () => ({
          totalHits: 0,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(EMAIL_PROVIDER)
      .useValue(new ThrowingEmail())
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());

  it('500 with the stable PARTNER_LEAD_MAIL_FAILED code, and nothing sensitive in the response', async () => {
    const res = await request(app.getHttpServer())
      .post('/public/partner-lead')
      .send(valid);

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({
      statusCode: 500,
      code: 'PARTNER_LEAD_MAIL_FAILED',
    });
    // No message, cause, or stack — and no PII the visitor submitted — ever
    // reaches the client body.
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(valid.email);
    expect(raw).not.toContain(valid.phone);
    expect(raw).not.toContain(valid.address);
    expect(raw).not.toContain(valid.message);
    expect(raw).not.toContain('smtp connection refused');
    expect(raw.toLowerCase()).not.toContain('stack');
  });
});

describe('POST /public/partner-lead — rate limit (e2e, DB-free)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // No ThrottlerStorage override here — the route's own @Throttle(5/60s)
    // (mirrors the auth endpoints) must actually kick in after 5 hits.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());

  it('returns 429 once the per-route limit (5/60s) is exceeded', async () => {
    const server = app.getHttpServer();
    for (let i = 0; i < 5; i++) {
      const res = await request(server)
        .post('/public/partner-lead')
        .send(valid);
      expect(res.status).toBeLessThan(300);
    }
    const blocked = await request(server)
      .post('/public/partner-lead')
      .send(valid);
    expect(blocked.status).toBe(429);
  });
});
