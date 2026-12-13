import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  dailyOffers,
  reservations,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Buyer reserve a bag (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;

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
      await truncateTestTables(db, [
        'chains',
        'venues',
        'users',
        'buyers',
        'daily_offers',
        'reservations',
        'reservation_events',
        'billing_items',
        'strikes',
      ]);
    });

    let seq = 0;
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }
    async function seedBuyer(opts: { verified?: boolean } = {}) {
      const [buyer] = await db
        .insert(buyers)
        .values(
          buyerValues({
            phone: `+38160${String(seq++).padStart(7, '0')}`,
            emailVerifiedAt: opts.verified === false ? null : new Date(),
          }),
        )
        .returning();
      if (!buyer) throw new Error('buyer');
      return {
        id: buyer.id,
        token: tokens.signAccess({ sub: buyer.id, kind: 'BUYER' }),
      };
    }
    async function seedPublishedOffer(
      bags: number,
      endOffsetMs = 2 * 3600_000,
    ) {
      const pib = `82${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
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
      if (!venue) throw new Error('venue');
      const now = Date.now();
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: belgradeToday(),
          bagCountTotal: bags,
          bagCountRemaining: bags,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now - 3600_000),
          windowEndUtc: new Date(now + endOffsetMs),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return { venue, offer };
    }
    async function seedStaffToken() {
      const pib = `83${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [user] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `o${seq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!user) throw new Error('user');
      return tokens.signAccess({ sub: user.id, kind: 'USER' });
    }

    it('reserve → RESERVED + 4-digit code + inventory −1', async () => {
      const buyer = await seedBuyer();
      const { offer } = await seedPublishedOffer(5);
      const res = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('RESERVED');
      expect(res.body.code).toMatch(/^\d{4}$/);
      const [row] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      if (!row) throw new Error('offer row');
      expect(row.bagCountRemaining).toBe(4);
    });

    it('S8: reserve after the pickup window ended → 409 OFFER_UNAVAILABLE, no decrement', async () => {
      const buyer = await seedBuyer();
      const { offer } = await seedPublishedOffer(5, -60_000);
      const res = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RESERVATION_OFFER_UNAVAILABLE');
      const [row] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      if (!row) throw new Error('offer row');
      expect(row.bagCountRemaining).toBe(5);
    });

    it('email gate: an unverified buyer cannot reserve → 403 EMAIL_UNVERIFIED', async () => {
      const buyer = await seedBuyer({ verified: false });
      const { offer } = await seedPublishedOffer(5);
      const res = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('RESERVATION_EMAIL_UNVERIFIED');
      // No bag was taken (the guard runs before the atomic decrement).
      const [row] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      expect(row?.bagCountRemaining).toBe(5);
    });

    it('O11: third reservation same venue+day → 409 DAILY_LIMIT_REACHED', async () => {
      const buyer = await seedBuyer();
      const { offer } = await seedPublishedOffer(5);
      const send = () =>
        request(app.getHttpServer())
          .post('/reservations')
          .set('authorization', `Bearer ${buyer.token}`)
          .send({ dailyOfferId: offer.id });
      expect((await send()).status).toBe(201);
      expect((await send()).status).toBe(201);
      const third = await send();
      expect(third.status).toBe(409);
      expect(third.body.code).toBe('RESERVATION_DAILY_LIMIT_REACHED');
    });

    it('O11 across categories: the limit counts per VENUE — 2× STANDARD then GURMAN → 409', async () => {
      const buyer = await seedBuyer();
      const { venue, offer } = await seedPublishedOffer(5);
      const now = Date.now();
      const [gurman] = await db
        .insert(dailyOffers)
        .values({
          venueId: venue.id,
          date: belgradeToday(),
          category: 'GURMAN',
          bagCountTotal: 3,
          bagCountRemaining: 3,
          price: 800,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now - 3600_000),
          windowEndUtc: new Date(now + 2 * 3600_000),
        })
        .returning();
      if (!gurman) throw new Error('gurman offer');
      const send = (dailyOfferId: string) =>
        request(app.getHttpServer())
          .post('/reservations')
          .set('authorization', `Bearer ${buyer.token}`)
          .send({ dailyOfferId });
      expect((await send(offer.id)).status).toBe(201);
      expect((await send(offer.id)).status).toBe(201);
      const third = await send(gurman.id);
      expect(third.status).toBe(409);
      expect(third.body.code).toBe('RESERVATION_DAILY_LIMIT_REACHED');
      // The other category's inventory was never touched.
      const [row] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, gurman.id));
      expect(row?.bagCountRemaining).toBe(3);
    });

    it('O11: a reservation the venue cancelled no longer counts toward the daily limit', async () => {
      const buyer = await seedBuyer();
      const { offer } = await seedPublishedOffer(5);
      const send = () =>
        request(app.getHttpServer())
          .post('/reservations')
          .set('authorization', `Bearer ${buyer.token}`)
          .send({ dailyOfferId: offer.id });
      const first = await send();
      expect(first.status).toBe(201);
      expect((await send()).status).toBe(201);
      expect((await send()).status).toBe(409);

      // The venue cancels the first one (seeded directly: this test is about
      // the limit, not the cancel flow).
      await db
        .update(reservations)
        .set({ status: 'CANCELLED_BY_VENUE' })
        .where(eq(reservations.id, first.body.id));

      expect((await send()).status).toBe(201);
    });

    it('sold-out race: 2 buyers on the last bag → exactly one 201, one 409', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const { offer } = await seedPublishedOffer(1);
      const [ra, rb] = await Promise.all([
        request(app.getHttpServer())
          .post('/reservations')
          .set('authorization', `Bearer ${a.token}`)
          .send({ dailyOfferId: offer.id }),
        request(app.getHttpServer())
          .post('/reservations')
          .set('authorization', `Bearer ${b.token}`)
          .send({ dailyOfferId: offer.id }),
      ]);
      expect([ra.status, rb.status].sort()).toEqual([201, 409]);
    });

    it('banned buyer → 403', async () => {
      const buyer = await seedBuyer();
      await db
        .update(buyers)
        .set({
          status: 'BANNED',
          banExpiresAt: new Date(Date.now() + 30 * 86400_000),
        })
        .where(eq(buyers.id, buyer.id));
      const { offer } = await seedPublishedOffer(5);
      const res = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('RESERVATION_BUYER_BANNED');
    });

    it('400 bad body; 401 unauthenticated; 403 STAFF token', async () => {
      const { offer } = await seedPublishedOffer(5);
      const buyer = await seedBuyer();
      expect(
        (
          await request(app.getHttpServer())
            .post('/reservations')
            .set('authorization', `Bearer ${buyer.token}`)
            .send({})
        ).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer())
            .post('/reservations')
            .send({ dailyOfferId: offer.id })
        ).status,
      ).toBe(401);
      const staffToken = await seedStaffToken();
      expect(
        (
          await request(app.getHttpServer())
            .post('/reservations')
            .set('authorization', `Bearer ${staffToken}`)
            .send({ dailyOfferId: offer.id })
        ).status,
      ).toBe(403);
    });

    it('a failure after the bag decrement rolls the whole reserve back (fault injection)', async () => {
      const { offer } = await seedPublishedOffer(3);
      const buyer = await seedBuyer();

      // Make the LAST write of the production reserve path fail — the event
      // row, after the decrement and the reservation insert have run — for
      // this buyer only, through a trigger in the test database.
      await db.execute(
        sql.raw(`
          CREATE FUNCTION fail_event_for_test_buyer() RETURNS trigger AS $$
          BEGIN
            IF (SELECT buyer_id FROM reservations WHERE id = NEW.reservation_id) = '${buyer.id}' THEN
              RAISE EXCEPTION 'injected fault: event insert';
            END IF;
            RETURN NEW;
          END $$ LANGUAGE plpgsql;
          CREATE TRIGGER fail_event_for_test_buyer BEFORE INSERT ON reservation_events
            FOR EACH ROW EXECUTE FUNCTION fail_event_for_test_buyer();
        `),
      );
      try {
        const res = await request(app.getHttpServer())
          .post('/reservations')
          .set('authorization', `Bearer ${buyer.token}`)
          .send({ dailyOfferId: offer.id });
        expect(res.status).toBe(500);
      } finally {
        await db.execute(
          sql.raw(`
            DROP TRIGGER fail_event_for_test_buyer ON reservation_events;
            DROP FUNCTION fail_event_for_test_buyer();
          `),
        );
      }

      const [after] = await db
        .select({ remaining: dailyOffers.bagCountRemaining })
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      expect(after?.remaining).toBe(3);
      expect(
        await db
          .select({ id: reservations.id })
          .from(reservations)
          .where(eq(reservations.buyerId, buyer.id)),
      ).toEqual([]);
    });
  },
);
