import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import type { BagCategory } from '@so/domain';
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
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'GET /me/reservations (e2e, DB)',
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
    async function seedReservation(
      buyerId: string,
      opts: {
        startOffsetMs: number;
        endOffsetMs: number;
        remaining?: number;
        category?: BagCategory;
        price?: number;
      },
    ) {
      const pib = `84${String(seq++).padStart(6, '0')}`;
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
          category: opts.category ?? 'STANDARD',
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
    async function seedStaffToken() {
      const pib = `84${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'SC', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [user] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `staff${seq}@test.local`,
          passwordHash,
          name: 'S',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!user) throw new Error('user');
      return tokens.signAccess({ sub: user.id, kind: 'USER' });
    }

    it('returns only the caller reservations with the buyer DTO (own code)', async () => {
      const a = await seedBuyer();
      const b = await seedBuyer();
      const mine = await seedReservation(a.id, {
        startOffsetMs: -5 * 60_000,
        endOffsetMs: 2 * 3600_000,
      });
      await seedReservation(b.id, {
        startOffsetMs: -5 * 60_000,
        endOffsetMs: 2 * 3600_000,
      });
      const res = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0].id).toBe(mine.reservation.id);
      // S2/S3 grace as data: confirm stays possible until windowEnd + 60min.
      expect(new Date(res.body[0].collectableUntil).getTime()).toBe(
        new Date(res.body[0].windowEndUtc).getTime() + 3600_000,
      );
      expect(res.body[0].code).toBe(mine.reservation.code);
      expect(res.body[0].venue.name).toBe('V');
      expect('buyerId' in res.body[0]).toBe(false);
      expect('swipeLat' in res.body[0]).toBe(false);
    });

    it('disputableUntil: noShowMarkedAt + 24h on NO_SHOW, null otherwise', async () => {
      const a = await seedBuyer();
      const { reservation } = await seedReservation(a.id, {
        startOffsetMs: -3 * 3600_000,
        endOffsetMs: -2 * 3600_000,
      });
      const markedAt = new Date(Date.now() - 30 * 60_000);
      await db
        .update(reservations)
        .set({ status: 'NO_SHOW', noShowMarkedAt: markedAt })
        .where(sql`id = ${reservation.id}`);
      const res = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(new Date(res.body[0].disputableUntil).getTime()).toBe(
        markedAt.getTime() + 24 * 3600_000,
      );
      const b = await seedBuyer();
      await seedReservation(b.id, {
        startOffsetMs: 3600_000,
        endOffsetMs: 2 * 3600_000,
      });
      const reserved = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${b.token}`);
      expect(reserved.body[0].disputableUntil).toBeNull();
    });

    it('carries the cancel deadline as data (windowStart − 2h) + venue type/logo', async () => {
      const a = await seedBuyer();
      const mine = await seedReservation(a.id, {
        startOffsetMs: 3 * 3600_000,
        endOffsetMs: 4 * 3600_000,
      });
      const res = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(new Date(res.body[0].cancellableUntil).getTime()).toBe(
        new Date(mine.offer.windowStartUtc).getTime() - 2 * 3600_000,
      );
      expect(res.body[0].venue.type).toBe('BAKERY');
      // Seeded chain has no logo — the field is present and explicitly null.
      expect(res.body[0].venue.logoUrl).toBeNull();
    });

    // WHICH bag was reserved. O11 lets a buyer hold a Standard AND a
    // Gurman at the same venue on the same day — the DTO must say which.
    it('carries the reserved offer category (GURMAN) with its price', async () => {
      const a = await seedBuyer();
      await seedReservation(a.id, {
        startOffsetMs: 3600_000,
        endOffsetMs: 2 * 3600_000,
        category: 'GURMAN',
        price: 800,
      });
      const res = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(res.body[0].category).toBe('GURMAN');
      expect(res.body[0].price).toBe(800);
    });

    it('401 unauthenticated; 403 STAFF token', async () => {
      expect(
        (await request(app.getHttpServer()).get('/me/reservations')).status,
      ).toBe(401);
      const staffToken = await seedStaffToken();
      expect(
        (
          await request(app.getHttpServer())
            .get('/me/reservations')
            .set('authorization', `Bearer ${staffToken}`)
        ).status,
      ).toBe(403);
    });
  },
);
