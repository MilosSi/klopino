import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chains,
  dailyOffers,
  reservationEvents,
  reservations,
  strikes,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Venue reservations (e2e, DB)',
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

    // Deterministic over a dirty DB: wipe the touched tables before each test so
    // seq-based seeds never collide on a re-run (project DB-e2e convention).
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
      const pib = `93${String(seq++).padStart(6, '0')}`;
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
    async function seedReservation(
      venueId: string,
      code: string,
      phone: string,
      date: string,
      offerOverrides: {
        category?: 'STANDARD' | 'PREMIUM' | 'GURMAN';
        price?: number;
      } = {},
    ) {
      const now = Date.now();
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date,
          bagCountTotal: 5,
          bagCountRemaining: 4,
          price: 400,
          windowStartUtc: new Date(now - 3600_000),
          windowEndUtc: new Date(now + 2 * 3600_000),
          ...offerOverrides,
        })
        .returning();
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone }))
        .returning();
      if (!offer || !buyer) throw new Error('offer/buyer');
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId,
          buyerId: buyer.id,
          date,
          code,
          status: 'RESERVED',
          swipeLat: 44.81,
          swipeLng: 20.46,
          swipeAt: new Date(),
        })
        .returning();
      if (!r) throw new Error('reservation');
      return { offer, buyer, reservation: r };
    }
    async function ownerAgent(email: string) {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password: 'pw' });
      return agent;
    }
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }

    it('lists today reservations and never leaks swipe geolocation', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { offer } = await seedReservation(
        venue.id,
        '1234',
        '+381601111122',
        belgradeToday(),
      );
      const agent = await ownerAgent(owner.email);
      const res = await agent.get(`/venues/${venue.id}/reservations`);
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0]).toMatchObject({ code: '1234', status: 'RESERVED' });
      // The no-show countdown target is served as data (windowEnd + 60min).
      expect(new Date(res.body[0].noShowDeadlineUtc).getTime()).toBe(
        offer.windowEndUtc.getTime() + 3600_000,
      );
      expect('swipeLat' in res.body[0]).toBe(false);
      expect('swipeLng' in res.body[0]).toBe(false);
      expect('buyerId' in res.body[0]).toBe(false);
      // S9: the buyer's name + a MASKED phone identify who is at the
      // counter; the full number never crosses the API.
      expect(typeof res.body[0].buyerName).toBe('string');
      expect(res.body[0].buyerPhoneMasked).toBe('+3816•••••22');
      expect('buyerPhone' in res.body[0]).toBe(false);
    });

    it('list + lookup carry the reserved offer — dailyOfferId, category, price', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { offer } = await seedReservation(
        venue.id,
        '8811',
        '+381601111133',
        belgradeToday(),
        { category: 'GURMAN', price: 800 },
      );
      const agent = await ownerAgent(owner.email);

      const list = await agent.get(`/venues/${venue.id}/reservations`);
      expect(list.status).toBe(200);
      expect(list.body[0]).toMatchObject({
        dailyOfferId: offer.id,
        category: 'GURMAN',
        price: 800,
      });

      const lookup = await agent.get(
        `/venues/${venue.id}/reservations?code=8811`,
      );
      expect(lookup.status).toBe(200);
      expect(lookup.body[0]).toMatchObject({
        dailyOfferId: offer.id,
        category: 'GURMAN',
        price: 800,
      });
    });

    it('finds by code and by phone suffix (S9)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      await seedReservation(venue.id, '4321', '+381609998877', belgradeToday());
      const agent = await ownerAgent(owner.email);
      expect(
        (await agent.get(`/venues/${venue.id}/reservations?code=4321`)).body
          .length,
      ).toBe(1);
      expect(
        (await agent.get(`/venues/${venue.id}/reservations?phoneSuffix=8877`))
          .body.length,
      ).toBe(1);
    });

    it('IDOR: owner A cannot list venue B reservations (404)', async () => {
      const a = await seedVenueWithOwner();
      const b = await seedVenueWithOwner();
      const agentA = await ownerAgent(a.owner.email);
      expect(
        (await agentA.get(`/venues/${b.venue.id}/reservations`)).status,
      ).toBe(404);
    });

    it('401 unauthenticated', async () => {
      const { venue } = await seedVenueWithOwner();
      expect(
        (
          await request(app.getHttpServer()).get(
            `/venues/${venue.id}/reservations`,
          )
        ).status,
      ).toBe(401);
    });

    async function billCount(reservationId: string) {
      const rows = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservationId));
      return rows.length;
    }

    it('S1: confirm by code → COLLECTED, exactly one BAG_FEE', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { reservation } = await seedReservation(
        venue.id,
        '1111',
        '+381601234500',
        belgradeToday(),
      );
      const agent = await ownerAgent(owner.email);
      const res = await agent
        .post(`/reservations/${reservation.id}/confirm`)
        .send({ collectedVia: 'VENUE_CODE' });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('COLLECTED');
      expect(await billCount(reservation.id)).toBe(1);
    });

    it('S1 double-tap: sequential confirm stays COLLECTED with one BAG_FEE', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { reservation } = await seedReservation(
        venue.id,
        '2222',
        '+381601234501',
        belgradeToday(),
      );
      const agent = await ownerAgent(owner.email);
      await agent
        .post(`/reservations/${reservation.id}/confirm`)
        .send({ collectedVia: 'VENUE_CODE' });
      const second = await agent
        .post(`/reservations/${reservation.id}/confirm`)
        .send({ collectedVia: 'VENUE_CODE' });
      expect(second.status).toBe(201);
      expect(second.body.status).toBe('COLLECTED');
      expect(await billCount(reservation.id)).toBe(1);
    });

    it('S1 double-tap: concurrent confirm yields one BAG_FEE (FOR UPDATE serialization)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { reservation } = await seedReservation(
        venue.id,
        '3333',
        '+381601234502',
        belgradeToday(),
      );
      const agent = await ownerAgent(owner.email);
      const [a, b] = await Promise.all([
        agent
          .post(`/reservations/${reservation.id}/confirm`)
          .send({ collectedVia: 'VENUE_CODE' }),
        agent
          .post(`/reservations/${reservation.id}/confirm`)
          .send({ collectedVia: 'VENUE_CODE' }),
      ]);
      expect([a.status, b.status].every((s) => s === 201)).toBe(true);
      expect(await billCount(reservation.id)).toBe(1);
    });

    it('S4: no-show → NO_SHOW + one strike; double-tap keeps one strike; not billed', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { reservation, buyer } = await seedReservation(
        venue.id,
        '4444',
        '+381601234503',
        belgradeToday(),
      );
      const agent = await ownerAgent(owner.email);
      const res = await agent
        .post(`/reservations/${reservation.id}/no-show`)
        .send({});
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('NO_SHOW');
      await agent.post(`/reservations/${reservation.id}/no-show`).send({});
      const strikeRows = await db
        .select()
        .from(strikes)
        .where(eq(strikes.buyerId, buyer.id));
      expect(strikeRows.length).toBe(1);
      expect(await billCount(reservation.id)).toBe(0);
    });

    it('IDOR: STAFF of venue A cannot confirm venue B reservation (404)', async () => {
      const a = await seedVenueWithOwner();
      const b = await seedVenueWithOwner();
      const { reservation } = await seedReservation(
        b.venue.id,
        '5555',
        '+381601234504',
        belgradeToday(),
      );
      const agentA = await ownerAgent(a.owner.email);
      const res = await agentA
        .post(`/reservations/${reservation.id}/confirm`)
        .send({ collectedVia: 'VENUE_CODE' });
      expect(res.status).toBe(404);
    });

    it('400 on bad collectedVia; 401 unauthenticated', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const { reservation } = await seedReservation(
        venue.id,
        '6666',
        '+381601234505',
        belgradeToday(),
      );
      const agent = await ownerAgent(owner.email);
      expect(
        (
          await agent
            .post(`/reservations/${reservation.id}/confirm`)
            .send({ collectedVia: 'ADMIN' })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${reservation.id}/confirm`)
            .send({ collectedVia: 'VENUE_CODE' })
        ).status,
      ).toBe(401);
    });

    describe('POST /reservations/:id/venue-cancel', () => {
      async function seedBuyerToken() {
        const [buyer] = await db
          .insert(buyers)
          .values(
            buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
          )
          .returning();
        if (!buyer) throw new Error('buyer');
        return tokens.signAccess({ sub: buyer.id, kind: 'BUYER' });
      }

      async function offerRemaining(
        offerId: string,
      ): Promise<number | undefined> {
        const [row] = await db
          .select({ bagCountRemaining: dailyOffers.bagCountRemaining })
          .from(dailyOffers)
          .where(eq(dailyOffers.id, offerId));
        return row?.bagCountRemaining;
      }

      it('happy path: SOLD_OUT_OFFLINE cancels, restores inventory, stamps reason + null note + event payload', async () => {
        const { owner, venue } = await seedVenueWithOwner();
        const { offer, reservation } = await seedReservation(
          venue.id,
          '7001',
          '+381601234510',
          belgradeToday(),
        );
        const agent = await ownerAgent(owner.email);
        const res = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'SOLD_OUT_OFFLINE' });
        expect(res.status).toBe(201);
        expect(res.body.status).toBe('CANCELLED_BY_VENUE');

        expect(await offerRemaining(offer.id)).toBe(
          offer.bagCountRemaining + 1,
        );

        const [row] = await db
          .select()
          .from(reservations)
          .where(eq(reservations.id, reservation.id));
        expect(row?.status).toBe('CANCELLED_BY_VENUE');
        expect(row?.cancellationReason).toBe('SOLD_OUT_OFFLINE');
        expect(row?.cancellationNote).toBeNull();

        const events = await db
          .select()
          .from(reservationEvents)
          .where(eq(reservationEvents.reservationId, reservation.id));
        const cancelEvent = events.find((e) => e.event === 'VENUE_CANCEL');
        expect(cancelEvent?.actor).toBe('VENUE');
        expect(cancelEvent?.payload).toEqual({
          reason: 'SOLD_OUT_OFFLINE',
          note: null,
        });
      });

      it('OTHER with a note persists it on the row and the event payload', async () => {
        const { owner, venue } = await seedVenueWithOwner();
        const { reservation } = await seedReservation(
          venue.id,
          '7002',
          '+381601234511',
          belgradeToday(),
        );
        const agent = await ownerAgent(owner.email);
        const res = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'OTHER', note: 'Radnik je pogrešio.' });
        expect(res.status).toBe(201);

        const [row] = await db
          .select()
          .from(reservations)
          .where(eq(reservations.id, reservation.id));
        expect(row?.cancellationReason).toBe('OTHER');
        expect(row?.cancellationNote).toBe('Radnik je pogrešio.');

        const events = await db
          .select()
          .from(reservationEvents)
          .where(eq(reservationEvents.reservationId, reservation.id));
        const cancelEvent = events.find((e) => e.event === 'VENUE_CANCEL');
        expect(cancelEvent?.payload).toEqual({
          reason: 'OTHER',
          note: 'Radnik je pogrešio.',
        });
      });

      it('IDOR: STAFF of venue A cannot venue-cancel venue B reservation (404)', async () => {
        const a = await seedVenueWithOwner();
        const b = await seedVenueWithOwner();
        const { reservation } = await seedReservation(
          b.venue.id,
          '7003',
          '+381601234512',
          belgradeToday(),
        );
        const agentA = await ownerAgent(a.owner.email);
        const res = await agentA
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'SOLD_OUT_OFFLINE' });
        expect(res.status).toBe(404);
      });

      it('400: OTHER without a note is rejected', async () => {
        const { owner, venue } = await seedVenueWithOwner();
        const { reservation } = await seedReservation(
          venue.id,
          '7004',
          '+381601234513',
          belgradeToday(),
        );
        const agent = await ownerAgent(owner.email);
        const res = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'OTHER' });
        expect(res.status).toBe(400);
      });

      it('400: a missing reason is rejected', async () => {
        const { owner, venue } = await seedVenueWithOwner();
        const { reservation } = await seedReservation(
          venue.id,
          '7005',
          '+381601234514',
          belgradeToday(),
        );
        const agent = await ownerAgent(owner.email);
        const res = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({});
        expect(res.status).toBe(400);
      });

      it('idempotent double tap: a second call with a different reason keeps the original reason/note; inventory restored once', async () => {
        const { owner, venue } = await seedVenueWithOwner();
        const { offer, reservation } = await seedReservation(
          venue.id,
          '7006',
          '+381601234515',
          belgradeToday(),
        );
        const agent = await ownerAgent(owner.email);
        const first = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'SOLD_OUT_OFFLINE' });
        expect(first.status).toBe(201);
        const second = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'STAFF_ERROR' });
        expect(second.status).toBe(201);
        expect(second.body.status).toBe('CANCELLED_BY_VENUE');

        const [row] = await db
          .select()
          .from(reservations)
          .where(eq(reservations.id, reservation.id));
        expect(row?.cancellationReason).toBe('SOLD_OUT_OFFLINE');
        expect(row?.cancellationNote).toBeNull();
        expect(await offerRemaining(offer.id)).toBe(
          offer.bagCountRemaining + 1,
        );
      });

      it('409: rejected after the collection deadline (windowEnd + 60min)', async () => {
        const { owner, venue } = await seedVenueWithOwner();
        const now = Date.now();
        const [offer] = await db
          .insert(dailyOffers)
          .values({
            category: 'STANDARD',
            venueId: venue.id,
            date: belgradeToday(),
            bagCountTotal: 5,
            bagCountRemaining: 4,
            price: 400,
            windowStartUtc: new Date(now - 5 * 3600_000),
            // windowEnd 2h ago ⇒ collectionDeadline (windowEnd+60min) 1h ago.
            windowEndUtc: new Date(now - 2 * 3600_000),
          })
          .returning();
        if (!offer) throw new Error('offer');
        const [buyer] = await db
          .insert(buyers)
          .values(buyerValues({ phone: '+381601234516' }))
          .returning();
        if (!buyer) throw new Error('buyer');
        const [reservation] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: belgradeToday(),
            code: '7007',
            status: 'RESERVED',
          })
          .returning();
        if (!reservation) throw new Error('reservation');

        const agent = await ownerAgent(owner.email);
        const res = await agent
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .send({ reason: 'SOLD_OUT_OFFLINE' });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('RESERVATION_DEADLINE_PASSED');
      });

      it('403: a buyer token is rejected (role guard)', async () => {
        const { venue } = await seedVenueWithOwner();
        const { reservation } = await seedReservation(
          venue.id,
          '7008',
          '+381601234517',
          belgradeToday(),
        );
        const buyerToken = await seedBuyerToken();
        const res = await request(app.getHttpServer())
          .post(`/reservations/${reservation.id}/venue-cancel`)
          .set('authorization', `Bearer ${buyerToken}`)
          .send({ reason: 'SOLD_OUT_OFFLINE' });
        expect(res.status).toBe(403);
      });
    });
  },
);
