import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  dailyOffers,
  ratings,
  reservations,
  venues,
} from '@so/db/schema';

import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { buyerValues } from './fixtures';

describe.skipIf(!process.env.RUN_DB_TESTS)('Ratings (e2e, DB) — O14', () => {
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
      'buyers',
      'daily_offers',
      'reservations',
      'ratings',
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
      .values(buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }))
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
      status?: 'RESERVED' | 'COLLECTED' | 'AUTO_CLOSED' | 'NO_SHOW';
      endOffsetMs?: number;
    } = {},
  ) {
    const pib = `86${String(seq++).padStart(6, '0')}`;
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
    const endOffsetMs = opts.endOffsetMs ?? -1 * 3600_000; // ended an hour ago
    const [offer] = await db
      .insert(dailyOffers)
      .values({
        category: 'STANDARD',
        venueId: venue.id,
        date: belgradeToday(),
        bagCountTotal: 5,
        bagCountRemaining: 4,
        price: 400,
        status: 'PUBLISHED',
        windowStartUtc: new Date(now + endOffsetMs - 3600_000),
        windowEndUtc: new Date(now + endOffsetMs),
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
        status: opts.status ?? 'COLLECTED',
        collectedVia:
          (opts.status ?? 'COLLECTED') === 'COLLECTED' ? 'BUYER_SWIPE' : null,
      })
      .returning();
    if (!r) throw new Error('reservation');
    return { venue, offer, reservation: r };
  }
  function rate(token: string, reservationId: string, stars: number) {
    return request(app.getHttpServer())
      .post('/me/ratings')
      .set('authorization', `Bearer ${token}`)
      .send({ reservationId, stars });
  }

  it('rates a COLLECTED bag within the window (201, echo DTO)', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id);
    const res = await rate(buyer.token, reservation.id, 4);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ reservationId: reservation.id, stars: 4 });
  });

  it('409 RATING_NOT_COLLECTED on a RESERVED reservation', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id, {
      status: 'RESERVED',
      endOffsetMs: 3600_000,
    });
    const res = await rate(buyer.token, reservation.id, 5);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RATING_NOT_COLLECTED');
  });

  // S3 auto-close is NOT a confirmed collection — neither party confirmed, so
  // it cannot earn a rating (also keeps the swipe incentive honest).
  it('409 RATING_NOT_COLLECTED on AUTO_CLOSED', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id, {
      status: 'AUTO_CLOSED',
    });
    const res = await rate(buyer.token, reservation.id, 1);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RATING_NOT_COLLECTED');
  });

  it('409 RATING_CLOSED once the 48h window has passed', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id, {
      endOffsetMs: -49 * 3600_000,
    });
    const res = await rate(buyer.token, reservation.id, 5);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RATING_CLOSED');
  });

  it('409 RATING_EXISTS on a second rating (one shot, no edits)', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id);
    expect((await rate(buyer.token, reservation.id, 5)).status).toBe(201);
    const again = await rate(buyer.token, reservation.id, 1);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('RATING_EXISTS');
    const rows = await db.select().from(ratings);
    expect(rows.length).toBe(1);
    expect(rows[0]?.stars).toBe(5);
  });

  it("404 on another buyer's reservation (IDOR — existence hidden)", async () => {
    const owner = await seedBuyer();
    const attacker = await seedBuyer();
    const { reservation } = await seedReservation(owner.id);
    expect((await rate(attacker.token, reservation.id, 1)).status).toBe(404);
  });

  it('400 on out-of-range stars (validation)', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id);
    expect((await rate(buyer.token, reservation.id, 0)).status).toBe(400);
    expect((await rate(buyer.token, reservation.id, 6)).status).toBe(400);
  });

  it('401 without a token', async () => {
    const buyer = await seedBuyer();
    const { reservation } = await seedReservation(buyer.id);
    const res = await request(app.getHttpServer())
      .post('/me/ratings')
      .send({ reservationId: reservation.id, stars: 5 });
    expect(res.status).toBe(401);
  });

  describe('GET /me/reservations carries rating data (rules as data)', () => {
    it('unrated fresh COLLECTED: rating null, rateableUntil = windowEnd + 48h', async () => {
      const buyer = await seedBuyer();
      const { offer } = await seedReservation(buyer.id);
      const res = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${buyer.token}`);
      expect(res.status).toBe(200);
      expect(res.body[0].rating).toBeNull();
      expect(new Date(res.body[0].rateableUntil).getTime()).toBe(
        offer.windowEndUtc.getTime() + 48 * 3600_000,
      );
    });

    it('after rating: rating carries the stars, rateableUntil null', async () => {
      const buyer = await seedBuyer();
      const { reservation } = await seedReservation(buyer.id);
      await rate(buyer.token, reservation.id, 3);
      const res = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${buyer.token}`);
      expect(res.body[0].rating).toBe(3);
      expect(res.body[0].rateableUntil).toBeNull();
    });

    it('RESERVED and expired-window COLLECTED: both fields null', async () => {
      const buyer = await seedBuyer();
      await seedReservation(buyer.id, {
        status: 'RESERVED',
        endOffsetMs: 3600_000,
      });
      const stale = await seedBuyer();
      await seedReservation(stale.id, { endOffsetMs: -49 * 3600_000 });
      const reserved = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${buyer.token}`);
      expect(reserved.body[0].rating).toBeNull();
      expect(reserved.body[0].rateableUntil).toBeNull();
      const expired = await request(app.getHttpServer())
        .get('/me/reservations')
        .set('authorization', `Bearer ${stale.token}`);
      expect(expired.body[0].rating).toBeNull();
      expect(expired.body[0].rateableUntil).toBeNull();
    });
  });
});
