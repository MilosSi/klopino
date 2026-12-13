import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chainPricing,
  chains,
  dailyOffers,
  reservations,
  strikes,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Buyer collect: cancel + swipe (e2e, DB)',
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
    async function seedBuyer() {
      const [buyer] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!buyer) throw new Error('buyer');
      return {
        id: buyer.id,
        token: tokens.signAccess({ sub: buyer.id, kind: 'BUYER' }),
      };
    }
    // window controls the deadline scenario via offsets from now:
    //   swipe S2: start now-5min, end now+2h (in range)
    //   on-time cancel S5: start now+3h (cutoff = start-2h = now+1h > now → on time)
    //   late cancel S6: start now+1h (cutoff = now-1h < now → late)
    async function seedReservation(
      buyerId: string,
      opts: {
        startOffsetMs: number;
        endOffsetMs: number;
        remaining?: number;
        price?: number;
        percentBp?: number;
        trialEndsAt?: Date;
      },
    ) {
      const pib = `84${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      if (opts.percentBp !== undefined) {
        await db.insert(chainPricing).values({
          chainId: chain.id,
          feeModel: 'PERCENT',
          bagFee: null,
          bagFeePercentBp: opts.percentBp,
          monthlyFeePerVenue: 1000,
          validFromPeriod: '2020-01',
        });
      }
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
          trialEndsAt: opts.trialEndsAt ?? null,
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
          bagCountTotal: 5,
          bagCountRemaining: opts.remaining ?? 4,
          price: opts.price ?? 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now + opts.startOffsetMs),
          windowEndUtc: new Date(now + opts.endOffsetMs),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId,
          date: belgradeToday(),
          code: String(1000 + (seq % 9000)).padStart(4, '0'),
          status: 'RESERVED',
        })
        .returning();
      if (!r) throw new Error('reservation');
      return { venue, offer, reservation: r };
    }
    async function billCount(reservationId: string) {
      return (
        await db
          .select()
          .from(billingItems)
          .where(eq(billingItems.reservationId, reservationId))
      ).length;
    }

    it('S2: swipe within window → COLLECTED, swipeAt recorded, one BAG_FEE', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id, {
        startOffsetMs: -5 * 60_000,
        endOffsetMs: 2 * 3600_000,
      });
      const res = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/swipe`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ lat: 44.0, lng: 20.0 });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('COLLECTED');
      expect(res.body.swipeAt).toBeTruthy();
      expect(await billCount(reservation.id)).toBe(1);
    });

    async function bagFeeAmounts(reservationId: string) {
      return (
        await db
          .select({ type: billingItems.type, amount: billingItems.amount })
          .from(billingItems)
          .where(eq(billingItems.reservationId, reservationId))
      ).map((row) => `${row.type}:${row.amount}`);
    }
    async function swipeAs(token: string, reservationId: string) {
      return request(app.getHttpServer())
        .post(`/reservations/${reservationId}/swipe`)
        .set('authorization', `Bearer ${token}`)
        .send({ lat: 44.0, lng: 20.0 });
    }

    describe('PERCENT chain — fee from the offer snapshot price', () => {
      it('15 % × 450 → BAG_FEE amount 68 (half-up), from daily_offers.price', async () => {
        const buyer = await seedBuyer();
        const { reservation, offer } = await seedReservation(buyer.id, {
          startOffsetMs: -5 * 60_000,
          endOffsetMs: 2 * 3600_000,
          price: 450,
          percentBp: 1500,
        });
        // The chains legacy column (80) must play no role on the PERCENT path.
        expect(offer.price).toBe(450);
        const infoSpy = vi.spyOn(PinoLogger.prototype, 'info');
        const res = await swipeAs(buyer.token, reservation.id);
        expect(res.status).toBe(201);
        expect(await bagFeeAmounts(reservation.id)).toEqual(['BAG_FEE:68']);
        // CLAUDE.md: every billing item creation is logged, with the model +
        // basis so a disputed amount can be traced without the DB.
        expect(infoSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'BILLING_ITEM_CREATE',
            reservationId: reservation.id,
            type: 'BAG_FEE',
            amount: 68,
            feeModel: 'PERCENT',
            price: 450,
          }),
          'billing item created',
        );
        infoSpy.mockRestore();
      });

      it('15 % × 449 → 67; a later offer-price edit never moves a booked item', async () => {
        const buyer = await seedBuyer();
        const { reservation, offer } = await seedReservation(buyer.id, {
          startOffsetMs: -5 * 60_000,
          endOffsetMs: 2 * 3600_000,
          price: 449,
          percentBp: 1500,
        });
        expect((await swipeAs(buyer.token, reservation.id)).status).toBe(201);
        expect(await bagFeeAmounts(reservation.id)).toEqual(['BAG_FEE:67']);
        await db
          .update(dailyOffers)
          .set({ price: 900 })
          .where(eq(dailyOffers.id, offer.id));
        // Idempotent re-delivery: still one item, still the booked 67.
        expect((await swipeAs(buyer.token, reservation.id)).status).toBe(201);
        expect(await bagFeeAmounts(reservation.id)).toEqual(['BAG_FEE:67']);
      });

      it('trial venue → no BAG_FEE item on a PERCENT chain either', async () => {
        const buyer = await seedBuyer();
        const { reservation } = await seedReservation(buyer.id, {
          startOffsetMs: -5 * 60_000,
          endOffsetMs: 2 * 3600_000,
          price: 450,
          percentBp: 1500,
          trialEndsAt: new Date(Date.now() + 30 * 86_400_000),
        });
        expect((await swipeAs(buyer.token, reservation.id)).status).toBe(201);
        expect(await bagFeeAmounts(reservation.id)).toEqual([]);
      });
    });

    it('S2 double swipe (sequential + concurrent) → still one BAG_FEE', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id, {
        startOffsetMs: -5 * 60_000,
        endOffsetMs: 2 * 3600_000,
      });
      const swipe = () =>
        request(app.getHttpServer())
          .post(`/reservations/${reservation.id}/swipe`)
          .set('authorization', `Bearer ${buyer.token}`)
          .send({ lat: 44, lng: 20 });
      await swipe();
      await swipe();
      const [c, d] = await Promise.all([swipe(), swipe()]);
      expect([c.status, d.status].every((s) => s === 201)).toBe(true);
      expect(await billCount(reservation.id)).toBe(1);
    });

    it('S5: on-time cancel → CANCELLED_ON_TIME, inventory restored, no strike', async () => {
      const buyer = await seedBuyer();
      const { offer, reservation } = await seedReservation(buyer.id, {
        startOffsetMs: 3 * 3600_000,
        endOffsetMs: 5 * 3600_000,
        remaining: 4,
      });
      const res = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/cancel`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({});
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('CANCELLED_ON_TIME');
      const [o] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      if (!o) throw new Error('offer');
      expect(o.bagCountRemaining).toBe(5);
      expect(
        (await db.select().from(strikes).where(eq(strikes.buyerId, buyer.id)))
          .length,
      ).toBe(0);
    });

    it('S6: late cancel → CANCELLED_LATE, restored, strike issued', async () => {
      const buyer = await seedBuyer();
      const { offer, reservation } = await seedReservation(buyer.id, {
        startOffsetMs: 60 * 60_000,
        endOffsetMs: 3 * 3600_000,
        remaining: 4,
      });
      const res = await request(app.getHttpServer())
        .post(`/reservations/${reservation.id}/cancel`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({});
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('CANCELLED_LATE');
      const [o] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      if (!o) throw new Error('offer');
      expect(o.bagCountRemaining).toBe(5);
      expect(
        (await db.select().from(strikes).where(eq(strikes.buyerId, buyer.id)))
          .length,
      ).toBe(1);
    });

    it('IDOR: buyer A cannot cancel/swipe buyer B reservation (404)', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const { reservation } = await seedReservation(b.id, {
        startOffsetMs: -5 * 60_000,
        endOffsetMs: 2 * 3600_000,
      });
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${reservation.id}/cancel`)
            .set('authorization', `Bearer ${a.token}`)
            .send({})
        ).status,
      ).toBe(404);
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${reservation.id}/swipe`)
            .set('authorization', `Bearer ${a.token}`)
            .send({ lat: 44, lng: 20 })
        ).status,
      ).toBe(404);
    });

    it('400 bad swipe coords; 401 unauthenticated', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id, {
        startOffsetMs: -5 * 60_000,
        endOffsetMs: 2 * 3600_000,
      });
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${reservation.id}/swipe`)
            .set('authorization', `Bearer ${buyer.token}`)
            .send({ lat: 999, lng: 0 })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer())
            .post(`/reservations/${reservation.id}/cancel`)
            .send({})
        ).status,
      ).toBe(401);
    });
  },
);
