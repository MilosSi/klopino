import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chains,
  dailyOffers,
  pushEvents,
  reservationEvents,
  reservations,
  strikes,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import request from 'supertest';

import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { ReservationService } from './../src/reservation/reservation.service';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Daily-offer adjust (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let reservationSvc: ReservationService;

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
      reservationSvc = moduleRef.get(ReservationService);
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
        'strikes',
      ]);
    });

    let seq = 0;
    async function seedVenueWithOwner() {
      const pib = `94${String(seq++).padStart(6, '0')}`;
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

    it('adjusts bag count; 0 → CLOSED; preserves reserved', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 3,
          price: 400,
          windowStartUtc: new Date(Date.now() - 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const agent = await ownerAgent(owner.email);
      const up = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 8 });
      expect(up.status).toBe(200);
      expect(up.body.bagCountTotal).toBe(8);
      const zero = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 0 });
      expect(zero.body.status).toBe('CLOSED');
    });

    it('409 DAILY_OFFER_BELOW_COMMITTED: the total cannot drop below bags already spoken for', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 4,
          bagCountRemaining: 2,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601111555' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      await db.insert(reservations).values([
        {
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '8801',
          status: 'RESERVED',
        },
        {
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '8802',
          status: 'COLLECTED',
        },
      ]);

      const agent = await ownerAgent(owner.email);
      const tooLow = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 1 });
      expect(tooLow.status).toBe(409);
      expect(tooLow.body.code).toBe('DAILY_OFFER_BELOW_COMMITTED');

      // Exactly at the floor is fine; 0 stays allowed (that is the close).
      expect(
        (
          await agent
            .patch(`/daily-offers/${offer.id}`)
            .send({ bagCountTotal: 2 })
        ).status,
      ).toBe(200);
      expect(
        (
          await agent
            .patch(`/daily-offers/${offer.id}`)
            .send({ bagCountTotal: 0 })
        ).status,
      ).toBe(200);
    });

    it('adjust after terminal outcomes: collected/no-show/auto-closed bags stay consumed', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 1,
          price: 400,
          windowStartUtc: new Date(Date.now() - 2 * 3600_000),
          windowEndUtc: new Date(Date.now() - 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601111666' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      await db.insert(reservations).values(
        (
          [
            ['9901', 'COLLECTED'],
            ['9902', 'NO_SHOW'],
            ['9903', 'AUTO_CLOSED'],
            ['9904', 'AUTO_CLOSED'],
            ['9905', 'CANCELLED_ON_TIME'],
          ] as const
        ).map(([code, status]) => ({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code,
          status,
        })),
      );

      // 4 bags are consumed (collected + no-show + 2 auto-closed; the on-time
      // cancel released its bag). Lowering the total to the floor must yield
      // remaining 0 — never "4 od 4".
      const agent = await ownerAgent(owner.email);
      const res = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 4 });
      expect(res.status).toBe(200);
      expect(res.body.bagCountTotal).toBe(4);
      expect(res.body.bagCountRemaining).toBe(0);

      const up = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 6 });
      expect(up.body.bagCountRemaining).toBe(2);
    });

    it('close (keep) → reopen still honours waiting reservations (no free-for-all counters)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 3,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601111444' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      await db.insert(reservations).values([
        {
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '5551',
          status: 'RESERVED',
        },
        {
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '5552',
          status: 'RESERVED',
        },
      ]);

      const agent = await ownerAgent(owner.email);
      // Soft close: buyers who reserved still come to collect.
      const closed = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 0 });
      expect(closed.body.status).toBe('CLOSED');

      // Reopen with 5: two buyers still wait, so only 3 bags are free.
      const reopened = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 5 });
      expect(reopened.status).toBe(200);
      expect(reopened.body.status).toBe('PUBLISHED');
      expect(reopened.body.bagCountTotal).toBe(5);
      expect(reopened.body.bagCountRemaining).toBe(3);
    });

    it('close-with-cancel: VENUE_CANCELs waiting reservations, leaves collected, no strike/billing', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 2,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601111222' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      const inserted = await db
        .insert(reservations)
        .values([
          {
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: '1111',
            status: 'RESERVED',
          },
          {
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: '2222',
            status: 'RESERVED',
          },
          {
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: '3333',
            status: 'COLLECTED',
          },
        ])
        .returning();
      expect(inserted).toHaveLength(3);

      const agent = await ownerAgent(owner.email);
      const res = await agent.patch(`/daily-offers/${offer.id}`).send({
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'NO_SURPLUS_TODAY',
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('CLOSED');
      expect(res.body.bagCountTotal).toBe(0);
      expect(res.body.bagCountRemaining).toBe(0);

      const rows = await db.select().from(reservations);
      const byCode = new Map(rows.map((r) => [r.code, r]));
      expect(byCode.get('1111')?.status).toBe('CANCELLED_BY_VENUE');
      expect(byCode.get('2222')?.status).toBe('CANCELLED_BY_VENUE');
      expect(byCode.get('3333')?.status).toBe('COLLECTED');
      // Every cancelled reservation of the offer is stamped with the reason
      // the venue supplied — not the old hardcoded placeholder.
      expect(byCode.get('1111')?.cancellationReason).toBe('NO_SURPLUS_TODAY');
      expect(byCode.get('2222')?.cancellationReason).toBe('NO_SURPLUS_TODAY');

      // Buyer's no-fault outcome: nothing billed, no strikes; audit rows exist.
      expect(await db.select().from(strikes)).toHaveLength(0);
      expect(await db.select().from(billingItems)).toHaveLength(0);
      const events = await db.select().from(reservationEvents);
      const cancels = events.filter((e) => e.event === 'VENUE_CANCEL');
      expect(cancels).toHaveLength(2);
      expect(cancels.every((e) => e.actor === 'VENUE')).toBe(true);
      expect(
        cancels.every(
          (e) =>
            typeof e.payload === 'object' &&
            e.payload !== null &&
            (e.payload as Record<string, unknown>).reason ===
              'NO_SURPLUS_TODAY',
        ),
      ).toBe(true);
    });

    it('close-with-cancel that fails midway rolls back and notifies nobody', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 3,
          bagCountRemaining: 1,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601111333' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      await db.insert(reservations).values(
        ['7001', '7002'].map((code) => ({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code,
          status: 'RESERVED' as const,
        })),
      );

      // The first cancellation succeeds inside the transaction; the second
      // fails, so the whole close must roll back.
      const original = reservationSvc.apply.bind(reservationSvc);
      let calls = 0;
      const spy = vi
        .spyOn(reservationSvc, 'apply')
        .mockImplementation(async (...args) => {
          calls += 1;
          if (calls === 2) throw new Error('injected failure');
          return original(...args);
        });
      try {
        const agent = await ownerAgent(owner.email);
        const res = await agent.patch(`/daily-offers/${offer.id}`).send({
          bagCountTotal: 0,
          cancelReservations: true,
          cancelReason: 'NO_SURPLUS_TODAY',
        });
        expect(res.status).toBe(500);
      } finally {
        spy.mockRestore();
      }

      const rows = await db.select().from(reservations);
      expect(rows.map((r) => r.status)).toEqual(['RESERVED', 'RESERVED']);
      expect(await db.select().from(reservationEvents)).toHaveLength(0);
      // No "venue cancelled" push or inbox entry for a cancel that never happened.
      expect(await db.select().from(pushEvents)).toHaveLength(0);
    });

    it('400: cancelReservations without a cancelReason is rejected', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 5,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const agent = await ownerAgent(owner.email);
      const res = await agent
        .patch(`/daily-offers/${offer.id}`)
        .send({ bagCountTotal: 0, cancelReservations: true });
      expect(res.status).toBe(400);
    });

    it('close-with-cancel is idempotent: a retry changes nothing and re-bills nothing', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 3,
          bagCountRemaining: 2,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601111333' }))
        .returning();
      if (!buyer) throw new Error('buyer');
      await db.insert(reservations).values({
        dailyOfferId: offer.id,
        venueId: venue.id,
        buyerId: buyer.id,
        date: today,
        code: '4444',
        status: 'RESERVED',
      });

      const agent = await ownerAgent(owner.email);
      const body = {
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: 'NO_SURPLUS_TODAY',
      };
      expect(
        (await agent.patch(`/daily-offers/${offer.id}`).send(body)).status,
      ).toBe(200);
      const retry = await agent.patch(`/daily-offers/${offer.id}`).send(body);
      expect(retry.status).toBe(200);
      expect(retry.body.status).toBe('CLOSED');

      const rows = await db.select().from(reservations);
      expect(rows[0]?.status).toBe('CANCELLED_BY_VENUE');
      // Exactly one VENUE_CANCEL audit row per reservation state change; the
      // idempotent retry appends its own event but must not re-restore or bill.
      expect(await db.select().from(billingItems)).toHaveLength(0);
      const offers = await db.select().from(dailyOffers);
      expect(offers[0]?.bagCountRemaining).toBe(0);
      expect(offers[0]?.bagCountTotal).toBe(0);
    });

    it('400: cancelReservations with a non-zero total is rejected', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 5,
          price: 400,
          windowStartUtc: new Date(Date.now() + 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const agent = await ownerAgent(owner.email);
      expect(
        (
          await agent
            .patch(`/daily-offers/${offer.id}`)
            .send({ bagCountTotal: 3, cancelReservations: true })
        ).status,
      ).toBe(400);
    });

    it('IDOR: owner A cannot adjust venue B offer (404)', async () => {
      const a = await seedVenueWithOwner();
      const b = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: b.venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 5,
          price: 400,
          windowStartUtc: new Date(Date.now() - 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const agentA = await ownerAgent(a.owner.email);
      expect(
        (
          await agentA
            .patch(`/daily-offers/${offer.id}`)
            .send({ bagCountTotal: 2 })
        ).status,
      ).toBe(404);
    });

    it('400 on negative count; 401 unauthenticated', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: today,
          bagCountTotal: 5,
          bagCountRemaining: 5,
          price: 400,
          windowStartUtc: new Date(Date.now() - 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const agent = await ownerAgent(owner.email);
      expect(
        (
          await agent
            .patch(`/daily-offers/${offer.id}`)
            .send({ bagCountTotal: -1 })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/daily-offers/${offer.id}`)
            .send({ bagCountTotal: 1 })
        ).status,
      ).toBe(401);
    });
  },
);
