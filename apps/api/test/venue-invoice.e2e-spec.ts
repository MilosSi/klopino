import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  chains,
  invoices,
  users,
  userVenues,
  venues,
} from '@so/db/schema';
import argon2 from 'argon2';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Venue invoice & statement (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;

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
        .compile();
      db = moduleRef.get<DbClient>(DB_CLIENT);
      app = moduleRef.createNestApplication<NestExpressApplication>({
        bufferLogs: true,
      });
      configureApp(app, validateEnv(process.env));
      await app.init();
    });
    afterAll(async () => app.close());

    beforeEach(async () => {
      await truncateTestTables(db, [
        'chains',
        'venues',
        'users',
        'user_venues',
        'buyers',
        'daily_offers',
        'reservations',
        'reservation_events',
        'billing_items',
        'invoices',
        'strikes',
      ]);
    });

    let seq = 0;
    async function seedVenueWithOwner() {
      const pib = `97${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [owner] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `o${seq}@x.test`,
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
          pib,
        })
        .returning();
      if (!owner || !venue) throw new Error('seed');
      return { chain, owner, venue };
    }

    async function ownerAgent(email: string) {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password: 'pw' });
      return agent;
    }

    it('chain owner lists chain invoices; venue statement sums items; cross-chain 404', async () => {
      const { owner, chain, venue } = await seedVenueWithOwner();
      await db.insert(invoices).values({
        chainId: chain.id,
        period: '2026-06',
        total: 1200,
        status: 'DRAFT',
      });
      await db.insert(billingItems).values({
        venueId: venue.id,
        type: 'MONTHLY_FEE',
        amount: 1200,
        period: '2026-06',
      });
      const agent = await ownerAgent(owner.email);
      const inv = await agent.get(`/chains/${chain.id}/invoices`);
      expect(inv.status).toBe(200);
      expect(inv.body.length).toBe(1);
      const stmt = await agent.get(
        `/venues/${venue.id}/statement?period=2026-06`,
      );
      expect(stmt.status).toBe(200);
      expect(stmt.body.items.length).toBe(1);
      expect(stmt.body.items[0].amount).toBe(1200);
      // A past period never projects — whatever will be billed is booked.
      expect(stmt.body.projectedMonthlyFee).toBeNull();
      const b = await seedVenueWithOwner();
      expect((await agent.get(`/chains/${b.chain.id}/invoices`)).status).toBe(
        404,
      );
      expect(
        (await agent.get(`/venues/${b.venue.id}/statement?period=2026-06`))
          .status,
      ).toBe(404);
    });

    it('the CURRENT month projects the upcoming monthly fee exactly like generation will bill it', async () => {
      const { owner, venue, chain } = await seedVenueWithOwner();
      // Not a trial scenario (that's covered by the pending-trial tests
      // below) — take the chain's trial out of the equation so a
      // never-published venue projects the ordinary fee, unaffected by
      // the pending-trial rule.
      await db
        .update(chains)
        .set({ trialDays: 0 })
        .where(eq(chains.id, chain.id));
      await db
        .update(venues)
        .set({ status: 'ACTIVE' })
        .where(eq(venues.id, venue.id));
      const period = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      })
        .format(new Date())
        .slice(0, 7);
      const agent = await ownerAgent(owner.email);

      // Fresh active venue, nothing booked yet → the fee the invoice WILL add.
      const fresh = await agent.get(
        `/venues/${venue.id}/statement?period=${period}`,
      );
      expect(fresh.body.items).toHaveLength(0);
      expect(fresh.body.projectedMonthlyFee).toBe(1200);

      // Deactivated with no activity → the month is free, nothing projected.
      await db
        .update(venues)
        .set({ deactivated: true })
        .where(eq(venues.id, venue.id));
      const idle = await agent.get(
        `/venues/${venue.id}/statement?period=${period}`,
      );
      expect(idle.body.projectedMonthlyFee).toBeNull();

      // Deactivated but WITH activity this month → bags booked + fee projected.
      await db.insert(billingItems).values({
        venueId: venue.id,
        type: 'BAG_FEE',
        amount: 80,
        period,
      });
      const worked = await agent.get(
        `/venues/${venue.id}/statement?period=${period}`,
      );
      expect(worked.body.items).toHaveLength(1);
      expect(worked.body.projectedMonthlyFee).toBe(1200);

      // Once the MONTHLY_FEE row is booked, nothing is projected on top.
      await db.insert(billingItems).values({
        venueId: venue.id,
        type: 'MONTHLY_FEE',
        amount: 1200,
        period,
      });
      const booked = await agent.get(
        `/venues/${venue.id}/statement?period=${period}`,
      );
      expect(booked.body.projectedMonthlyFee).toBeNull();
    });

    it('a PENDING venue (never published, chain default trial config) projects NO monthly fee', async () => {
      // seedVenueWithOwner leaves the venue in default ONBOARDING status with
      // both trial markers null; setting it ACTIVE alone (no trial start,
      // exactly what a real never-published FIRST_PUBLISH venue looks like)
      // must not project a fee while the chain (default trialDays 30) is
      // still offering a trial — nothing is paid during a trial.
      const { owner, venue } = await seedVenueWithOwner();
      await db
        .update(venues)
        .set({ status: 'ACTIVE' })
        .where(eq(venues.id, venue.id));
      const period = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      })
        .format(new Date())
        .slice(0, 7);
      const agent = await ownerAgent(owner.email);

      const pending = await agent.get(
        `/venues/${venue.id}/statement?period=${period}`,
      );
      expect(pending.body.items).toHaveLength(0);
      expect(pending.body.projectedMonthlyFee).toBeNull();
    });

    it('STAFF cannot read chain invoices (403); 400 on bad period; 401 unauthenticated', async () => {
      const { chain, venue, owner } = await seedVenueWithOwner();
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [staff] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `is${seq}@x.test`,
          passwordHash,
          name: 'S',
          role: 'VENUE_STAFF',
        })
        .returning();
      if (!staff) throw new Error('staff');
      await db
        .insert(userVenues)
        .values({ userId: staff.id, venueId: venue.id });
      const sAgent = request.agent(app.getHttpServer());
      await sAgent
        .post('/auth/login')
        .send({ email: staff.email, password: 'pw' });
      expect((await sAgent.get(`/chains/${chain.id}/invoices`)).status).toBe(
        403,
      );
      const oAgent = await ownerAgent(owner.email);
      expect(
        (await oAgent.get(`/venues/${venue.id}/statement?period=bad`)).status,
      ).toBe(400);
      expect(
        (await request(app.getHttpServer()).get(`/chains/${chain.id}/invoices`))
          .status,
      ).toBe(401);
    });

    // ── Owner PDF download ─────────────────────────────────────────────

    it('owner downloads the PDF of an ISSUED invoice; DRAFT 409; foreign chain 404 (IDOR); STAFF 403', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await db.insert(billingItems).values([
        { venueId: venue.id, type: 'BAG_FEE', amount: 80, period: '2026-06' },
        {
          venueId: venue.id,
          type: 'MONTHLY_FEE',
          amount: 1000,
          period: '2026-06',
        },
      ]);
      const [issued] = await db
        .insert(invoices)
        .values({
          chainId: chain.id,
          period: '2026-06',
          total: 1080,
          status: 'ISSUED',
          number: 'SO-77/2026',
          issuedAt: new Date('2026-07-01T08:00:00Z'),
        })
        .returning();
      const [draft] = await db
        .insert(invoices)
        .values({
          chainId: chain.id,
          period: '2026-05',
          total: 1000,
          status: 'DRAFT',
        })
        .returning();
      if (!issued || !draft) throw new Error('invoice seed');

      const agent = await ownerAgent(owner.email);
      const ok = await agent
        .get(`/chains/${chain.id}/invoices/${issued.id}/pdf`)
        .buffer()
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            cb(null, Buffer.concat(chunks));
          });
        });
      expect(ok.status).toBe(200);
      expect(ok.headers['content-type']).toBe('application/pdf');
      expect(ok.headers['content-disposition']).toBe(
        'attachment; filename="Faktura-SO-77-2026.pdf"',
      );
      expect((ok.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

      // DRAFT: nema broja ni pravne snage.
      const draftRes = await agent.get(
        `/chains/${chain.id}/invoices/${draft.id}/pdf`,
      );
      expect(draftRes.status).toBe(409);
      expect(draftRes.body.code).toBe('INVOICE_NOT_ISSUED');

      // IDOR: a foreign chain's route AND a foreign invoice id under the
      // owner's own chain both yield 404 — never 403, never bytes.
      const other = await seedVenueWithOwner();
      const [foreign] = await db
        .insert(invoices)
        .values({
          chainId: other.chain.id,
          period: '2026-06',
          total: 500,
          status: 'ISSUED',
          number: 'SO-78/2026',
          issuedAt: new Date('2026-07-01T08:00:00Z'),
        })
        .returning();
      if (!foreign) throw new Error('foreign invoice seed');
      expect(
        (
          await agent.get(
            `/chains/${other.chain.id}/invoices/${foreign.id}/pdf`,
          )
        ).status,
      ).toBe(404);
      expect(
        (await agent.get(`/chains/${chain.id}/invoices/${foreign.id}/pdf`))
          .status,
      ).toBe(404);

      // STAFF: role gate (403); unauthenticated: 401.
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [staff] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `pdfstaff${seq}@x.test`,
          passwordHash,
          name: 'S',
          role: 'VENUE_STAFF',
        })
        .returning();
      if (!staff) throw new Error('staff');
      await db
        .insert(userVenues)
        .values({ userId: staff.id, venueId: venue.id });
      const sAgent = request.agent(app.getHttpServer());
      await sAgent
        .post('/auth/login')
        .send({ email: staff.email, password: 'pw' });
      expect(
        (await sAgent.get(`/chains/${chain.id}/invoices/${issued.id}/pdf`))
          .status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).get(
            `/chains/${chain.id}/invoices/${issued.id}/pdf`,
          )
        ).status,
      ).toBe(401);
    });
  },
);
