import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chains,
  dailyOffers,
  reservations,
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

function belgradeToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Belgrade',
  }).format(new Date());
}

describe.skipIf(!process.env.RUN_DB_TESTS)('Owner overview (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;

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
  async function seedChain() {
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
        email: `ov${seq}@x.test`,
        passwordHash,
        name: 'O',
        role: 'CHAIN_OWNER',
      })
      .returning();
    const [staff] = await db
      .insert(users)
      .values({
        chainId: chain.id,
        email: `ovs${seq}@x.test`,
        passwordHash,
        name: 'S',
        role: 'VENUE_STAFF',
      })
      .returning();
    if (!owner || !staff) throw new Error('users');
    return { chain, owner, staff };
  }

  async function seedVenue(chainId: string, name: string) {
    const pib = `97${String(seq++).padStart(6, '0')}`;
    const [venue] = await db
      .insert(venues)
      .values({
        chainId,
        name,
        type: 'BAKERY',
        address: 'A',
        lat: 44,
        lng: 20,
        pib,
      })
      .returning();
    if (!venue) throw new Error('venue');
    return venue;
  }

  async function seedDay(
    venueId: string,
    date: string,
    price: number,
    rows: {
      status:
        | 'RESERVED'
        | 'COLLECTED'
        | 'AUTO_CLOSED'
        | 'NO_SHOW'
        | 'CANCELLED_ON_TIME';
    }[],
    total = 10,
    category: 'STANDARD' | 'PREMIUM' | 'GURMAN' = 'STANDARD',
  ) {
    const [offer] = await db
      .insert(dailyOffers)
      .values({
        category,
        venueId,
        date,
        bagCountTotal: total,
        bagCountRemaining: Math.max(0, total - rows.length),
        price,
        windowStartUtc: new Date(`${date}T17:30:00Z`),
        windowEndUtc: new Date(`${date}T18:30:00Z`),
      })
      .returning();
    if (!offer) throw new Error('offer');
    for (const row of rows) {
      const [buyer] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+3816${String(seq++).padStart(8, '0')}` }),
        )
        .returning();
      if (!buyer) throw new Error('buyer');
      await db.insert(reservations).values({
        dailyOfferId: offer.id,
        venueId,
        buyerId: buyer.id,
        date,
        code: String(1000 + seq),
        status: row.status,
      });
    }
    return offer;
  }

  async function login(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/auth/login').send({ email, password: 'pw' });
    return agent;
  }

  it('aggregates KPIs, trend and today-per-venue across the chain (AUTO_CLOSED counts as sold)', async () => {
    const { chain, owner } = await seedChain();
    const v1 = await seedVenue(chain.id, 'Vračar');
    const v2 = await seedVenue(chain.id, 'Stari grad');
    const today = belgradeToday();

    await seedDay(v1.id, today, 400, [
      { status: 'COLLECTED' },
      { status: 'COLLECTED' },
      { status: 'AUTO_CLOSED' },
      { status: 'NO_SHOW' },
      { status: 'RESERVED' },
      { status: 'CANCELLED_ON_TIME' },
    ]);
    await seedDay(v2.id, today, 500, [{ status: 'COLLECTED' }]);

    const agent = await login(owner.email);
    const res = await agent.get(`/overview?from=${today}&to=${today}`);
    expect(res.status).toBe(200);

    // Sold = 2 collected + 1 auto-closed (v1) + 1 collected (v2) = 4.
    expect(res.body.bagsSold).toBe(4);
    // Revenue = 3×400 + 1×500; cancellations and no-shows bill nothing here.
    expect(res.body.revenue).toBe(1700);
    // Terminal outcomes: 4 sold + 1 no-show → 80% / 20%.
    expect(res.body.pickupRate).toBeCloseTo(0.8);
    expect(res.body.noShowRate).toBeCloseTo(0.2);
    // Published 10 + 10 today; sold 4 → sell-through 20%; CO₂ = 4 × 2.7.
    expect(res.body.bagsPublished).toBe(20);
    expect(res.body.sellThroughRate).toBeCloseTo(0.2);
    expect(res.body.co2eSavedKg).toBeCloseTo(10.8);
    // Weekday panel spans 7 Monday-first averages.
    expect(res.body.weekdayAverages).toHaveLength(7);

    // The trend follows the selected range (here: just today), with revenue.
    expect(res.body.trend).toEqual([
      { date: today, bagsSold: 4, revenue: 1700 },
    ]);

    // A wider range spans exactly its days.
    const weekAgo = new Date(`${today}T00:00:00Z`);
    weekAgo.setUTCDate(weekAgo.getUTCDate() - 6);
    const week = await agent.get(
      `/overview?from=${weekAgo.toISOString().slice(0, 10)}&to=${today}`,
    );
    expect(week.body.trend).toHaveLength(7);

    // Comparison values are served so the UI can NAME them.
    expect(res.body.previous.bagsSold).toBe(0);

    // Attention: both venues published and are not sold out; the lone no-show
    // sits under the 5-outcome floor — a clean day, no invented urgency.
    expect(res.body.attention).toEqual([]);

    // Today per venue, alphabetical by name.
    expect(res.body.venuesToday).toEqual([
      {
        venueId: v2.id,
        name: 'Stari grad',
        published: 10,
        remaining: 9,
        reserved: 0,
        collected: 1,
        noShow: 0,
      },
      {
        venueId: v1.id,
        name: 'Vračar',
        published: 10,
        remaining: 4,
        reserved: 1,
        collected: 3,
        noShow: 1,
      },
    ]);
  });

  it('?venueId narrows to one venue; a foreign venue yields 404', async () => {
    const a = await seedChain();
    const b = await seedChain();
    const va = await seedVenue(a.chain.id, 'A1');
    const vb = await seedVenue(b.chain.id, 'B1');
    const today = belgradeToday();
    await seedDay(va.id, today, 400, [{ status: 'COLLECTED' }]);
    await seedDay(vb.id, today, 400, [{ status: 'COLLECTED' }]);

    const agent = await login(a.owner.email);
    const own = await agent.get(
      `/overview?from=${today}&to=${today}&venueId=${va.id}`,
    );
    expect(own.status).toBe(200);
    expect(own.body.bagsSold).toBe(1);
    expect(own.body.venuesToday).toHaveLength(1);

    expect(
      (await agent.get(`/overview?from=${today}&to=${today}&venueId=${vb.id}`))
        .status,
    ).toBe(404);
  });

  it('deltas compare with the previous equal period (yesterday for period=today)', async () => {
    const { chain, owner } = await seedChain();
    const venue = await seedVenue(chain.id, 'V');
    const today = belgradeToday();
    const yesterday = new Date(`${today}T00:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yISO = yesterday.toISOString().slice(0, 10);

    await seedDay(venue.id, yISO, 400, [
      { status: 'COLLECTED' },
      { status: 'COLLECTED' },
    ]);
    await seedDay(venue.id, today, 400, [
      { status: 'COLLECTED' },
      { status: 'COLLECTED' },
      { status: 'COLLECTED' },
    ]);

    const agent = await login(owner.email);
    const res = await agent.get(`/overview?from=${today}&to=${today}`);
    expect(res.body.bagsSold).toBe(3);
    expect(res.body.deltas.bagsSold).toBeCloseTo(0.5); // 3 vs 2
  });

  it('today-per-venue SUMS the day categories per venue (never the last row)', async () => {
    const { chain, owner } = await seedChain();
    const venue = await seedVenue(chain.id, 'Kategorije');
    const today = belgradeToday();
    // STANDARD 10 bags with one waiting reservation (remaining 9) + GURMAN 4/4.
    await seedDay(venue.id, today, 400, [{ status: 'RESERVED' }], 10);
    await seedDay(venue.id, today, 800, [], 4, 'GURMAN');

    const agent = await login(owner.email);
    const res = await agent.get(`/overview?from=${today}&to=${today}`);
    expect(res.status).toBe(200);
    // The venue's DAY, not one category: 14 published, 13 left, 1 waiting —
    // remaining + reserved can never exceed published.
    expect(res.body.venuesToday).toEqual([
      {
        venueId: venue.id,
        name: 'Kategorije',
        published: 14,
        remaining: 13,
        reserved: 1,
        collected: 0,
        noShow: 0,
      },
    ]);
    expect(res.body.attention).toEqual([]);
  });

  it('SOLD_OUT_TODAY needs EVERY category out — one live category keeps the venue off the signal', async () => {
    const { chain, owner } = await seedChain();
    // Two mixed venues, sold-out on OPPOSITE rungs of the ladder — which row
    // the query happens to return last must never decide the signal.
    const gurmanOut = await seedVenue(chain.id, 'A ima još');
    const standardOut = await seedVenue(chain.id, 'B ima još');
    const empty = await seedVenue(chain.id, 'C rasprodato');
    const today = belgradeToday();
    await seedDay(gurmanOut.id, today, 400, [], 4);
    await seedDay(
      gurmanOut.id,
      today,
      800,
      [{ status: 'COLLECTED' }],
      1,
      'GURMAN',
    );
    await seedDay(
      standardOut.id,
      today,
      400,
      [{ status: 'COLLECTED' }, { status: 'COLLECTED' }],
      2,
    );
    await seedDay(standardOut.id, today, 800, [], 4, 'GURMAN');
    // Empty: every category out.
    await seedDay(empty.id, today, 400, [{ status: 'COLLECTED' }], 1);
    await seedDay(empty.id, today, 800, [{ status: 'COLLECTED' }], 1, 'GURMAN');

    const agent = await login(owner.email);
    const res = await agent.get(`/overview?from=${today}&to=${today}`);
    expect(res.status).toBe(200);
    const soldOut = (
      res.body.attention as { kind: string; venueId: string | null }[]
    ).filter((signal) => signal.kind === 'SOLD_OUT_TODAY');
    expect(soldOut.map((signal) => signal.venueId)).toEqual([empty.id]);
  });

  it('platformFeeMonth sums this month billing items across the scope', async () => {
    const { chain, owner } = await seedChain();
    const venue = await seedVenue(chain.id, 'V');
    const today = belgradeToday();
    const period = today.slice(0, 7);
    await db.insert(billingItems).values([
      { venueId: venue.id, type: 'BAG_FEE', amount: 80, period },
      { venueId: venue.id, type: 'BAG_FEE', amount: 80, period },
      { venueId: venue.id, type: 'DISPUTE_CORRECTION', amount: -80, period },
      { venueId: venue.id, type: 'MONTHLY_FEE', amount: 400, period },
      // A previous month must not leak in.
      { venueId: venue.id, type: 'BAG_FEE', amount: 80, period: '2020-01' },
    ]);

    const agent = await login(owner.email);
    const res = await agent.get(`/overview?from=${today}&to=${today}`);
    expect(res.body.platformFeeMonth).toEqual({
      total: 480,
      bagFees: 80,
      monthlyFees: 400,
    });
  });

  it('403 for VENUE_STAFF (manager screen), 401 unauthenticated, 400 bad period', async () => {
    const { owner, staff } = await seedChain();
    const staffAgent = await login(staff.email);
    expect((await staffAgent.get('/overview')).status).toBe(403);

    expect((await request(app.getHttpServer()).get('/overview')).status).toBe(
      401,
    );

    const ownerAgent = await login(owner.email);
    // Reversed range and missing range are both invalid.
    expect(
      (await ownerAgent.get('/overview?from=2026-07-12&to=2026-07-01')).status,
    ).toBe(400);
    expect((await ownerAgent.get('/overview')).status).toBe(400);
  });
});
