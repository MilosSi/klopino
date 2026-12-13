// FIRST import on purpose — clears the issuer env before AppModule loads.
import './setup/clear-invoice-issuer-env';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { billingItems, chains, invoices, users, venues } from '@so/db/schema';
import argon2 from 'argon2';

import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import {
  EMAIL_PROVIDER,
  type EmailMessage,
  type EmailProvider,
} from './../src/infra/email/email.types';

class CapturingEmail implements EmailProvider {
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<void> {
    this.sent.push(msg);
  }
  reset(): void {
    this.sent = [];
  }
}

/**
 * Dev-mode degradation: with an INCOMPLETE issuer config the app still
 * boots (dev only — production refuses), the issue mail goes WITHOUT the PDF
 * (+ warn log inside the service) and the download endpoint answers 409.
 * Runs in its own file: env is read at boot, and vitest isolates workers per
 * file, so deleting the vars here never leaks into the other suites.
 */
describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Invoice PDF without issuer config (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    const email = new CapturingEmail();

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
      db = moduleRef.get<DbClient>(DB_CLIENT);
      tokens = moduleRef.get(TokenService);
      app = moduleRef.createNestApplication<NestExpressApplication>({
        bufferLogs: true,
      });
      configureApp(app, validateEnv(process.env));
      await app.init();
    });
    afterAll(async () => app.close());
    beforeEach(async () => {
      email.reset();
      await truncateTestTables(db, [
        'chains',
        'venues',
        'users',
        'buyers',
        'billing_items',
        'invoices',
        'audit_events',
      ]);
    });

    async function seed() {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [admin] = await db
        .insert(users)
        .values({
          email: 'admin-nc@x.test',
          passwordHash,
          name: 'Admin',
          role: 'ADMIN',
          chainId: null,
        })
        .returning();
      const [chain] = await db
        .insert(chains)
        .values({
          name: 'NoCfg',
          pib: '840000001',
          registrationNumber: '840000001',
        })
        .returning();
      if (!admin || !chain) throw new Error('seed failed');
      const [owner] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: 'owner-nc@x.test',
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib: '840000001',
        })
        .returning();
      if (!owner || !venue) throw new Error('seed failed');
      await db.insert(billingItems).values({
        venueId: venue.id,
        type: 'MONTHLY_FEE',
        amount: 1000,
        period: '2026-06',
      });
      const [invoice] = await db
        .insert(invoices)
        .values({ chainId: chain.id, period: '2026-06', total: 1000 })
        .returning();
      if (!invoice) throw new Error('seed failed');
      return {
        token: tokens.signAccess({ sub: admin.id, kind: 'USER' }),
        invoice,
      };
    }

    it('issue still mails the owner — WITHOUT an attachment', async () => {
      const { token, invoice } = await seed();
      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ISSUED');
      expect(res.body.number).not.toBeNull();

      expect(email.sent.length).toBe(1);
      expect(email.sent[0]?.attachments).toBeUndefined();
    });

    it('GET /admin/invoices/:id/pdf → 409 INVOICE_ISSUER_NOT_CONFIGURED', async () => {
      const { token, invoice } = await seed();
      await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${token}`);

      const res = await request(app.getHttpServer())
        .get(`/admin/invoices/${invoice.id}/pdf`)
        .set('authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INVOICE_ISSUER_NOT_CONFIGURED');
    });
  },
);
