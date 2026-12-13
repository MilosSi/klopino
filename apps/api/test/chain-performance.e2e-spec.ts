import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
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
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

// Fixed past window so the suite is deterministic (no "today" dependence).
const FROM = '2026-07-01';
const TO = '2026-07-10';
// previousWindow(FROM, TO) → 2026-06-21 … 2026-06-30.
const PREV_DAY = '2026-06-25';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Chain performance (e2e, DB)',
  () => {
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
      const pib = `98${String(seq++).padStart(6, '0')}`;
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
          email: `perf${seq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      const [staff] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `perfs${seq}@x.test`,
          passwordHash,
          name: 'S',
          role: 'VENUE_STAFF',
        })
        .returning();
      if (!owner || !staff) throw new Error('users');
      return { chain, owner, staff };
    }

    async function seedVenue(chainId: string, name: string) {
      const pib = `98${String(seq++).padStart(6, '0')}`;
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
      total = 20,
    ) {
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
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

    function statuses<S extends 'COLLECTED' | 'AUTO_CLOSED'>(
      status: S,
      count: number,
    ): { status: S }[] {
      return Array.from({ length: count }, () => ({ status }));
    }

    async function login(email: string) {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password: 'pw' });
      return agent;
    }

    it('aggregates per venue, benchmarks vs the chain average, and alerts — sold = COLLECTED + AUTO_CLOSED, cancellations excluded', async () => {
      const { chain, owner } = await seedChain();
      const good = await seedVenue(chain.id, 'Novi Beograd');
      const weak = await seedVenue(chain.id, 'Vračar');
      // good: 20 published @500, 12 collected + 2 auto-closed + 1 no-show + 1 cancelled → sold 14, revenue 7000, st 0.7
      await seedDay(good.id, '2026-07-02', 500, [
        ...statuses('COLLECTED', 12),
        ...statuses('AUTO_CLOSED', 2),
        { status: 'NO_SHOW' },
        { status: 'CANCELLED_ON_TIME' },
      ]);
      // weak: 20 published @400, 4 collected → sold 4, revenue 1600, st 0.2
      await seedDay(weak.id, '2026-07-03', 400, statuses('COLLECTED', 4));
      // previous window (good only): 20 published @500, 10 collected → prev revenue 5000
      await seedDay(good.id, PREV_DAY, 500, statuses('COLLECTED', 10));

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance?from=${FROM}&to=${TO}`,
      );
      expect(res.status).toBe(200);

      // Chain totals: published 40, sold 18, revenue 8600, st 0.45.
      expect(res.body.totals.published).toBe(40);
      expect(res.body.totals.sold).toBe(18);
      expect(res.body.totals.revenue).toBe(8600);
      expect(res.body.totals.sellThroughRate).toBeCloseTo(0.45);
      expect(res.body.totals.previous.revenue).toBe(5000);
      expect(res.body.totals.deltas.revenue).toBeCloseTo((8600 - 5000) / 5000);
      expect(res.body.locations).toEqual({ active: 2, total: 2 });
      expect(res.body.window).toEqual({
        start: FROM,
        end: TO,
        prevStart: '2026-06-21',
        prevEnd: '2026-06-30',
      });

      const weakRow = res.body.venues.find(
        (row: { name: string }) => row.name === 'Vračar',
      );
      expect(weakRow.sold).toBe(4);
      expect(weakRow.revenue).toBe(1600);
      expect(weakRow.sellThroughRate).toBeCloseTo(0.2);
      expect(weakRow.diffFromChainPp).toBeCloseTo(-0.25);
      expect(weakRow.status).toBe('NEEDS_ATTENTION');

      const goodRow = res.body.venues.find(
        (row: { name: string }) => row.name === 'Novi Beograd',
      );
      expect(goodRow.sold).toBe(14);
      expect(goodRow.status).toBe('EXCELLENT');
      expect(goodRow.previous.sold).toBe(10);
      // 1 no-show over 15 terminal outcomes (12 collected + 2 auto-closed + 1 no-show; cancellation excluded).
      expect(goodRow.noShowRate).toBeCloseTo(1 / 15);

      const kinds = res.body.alerts.map(
        (alert: { kind: string }) => alert.kind,
      );
      expect(kinds).toContain('SELL_THROUGH_BELOW_CHAIN');
      expect(kinds).toContain('TOP_PERFORMER');
      const below = res.body.alerts.find(
        (alert: { kind: string }) => alert.kind === 'SELL_THROUGH_BELOW_CHAIN',
      );
      expect(below.venueName).toBe('Vračar');

      // Trend day 2026-07-02: published 20, sold 14, revenue 7000; zero-filled elsewhere.
      const day = res.body.trend.find(
        (point: { date: string }) => point.date === '2026-07-02',
      );
      expect(day).toEqual({
        date: '2026-07-02',
        published: 20,
        sold: 14,
        revenue: 7000,
      });
      expect(res.body.trend).toHaveLength(10);
      const empty = res.body.trend.find(
        (point: { date: string }) => point.date === '2026-07-05',
      );
      expect(empty).toEqual({
        date: '2026-07-05',
        published: 0,
        sold: 0,
        revenue: 0,
      });
    });

    it('venue trend detail returns the per-day series for one venue of the chain', async () => {
      const { chain, owner } = await seedChain();
      const venue = await seedVenue(chain.id, 'Zemun');
      await seedDay(venue.id, '2026-07-04', 300, statuses('COLLECTED', 5));

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance/venues/${venue.id}?from=${FROM}&to=${TO}`,
      );
      expect(res.status).toBe(200);
      const day = res.body.trend.find(
        (point: { date: string }) => point.date === '2026-07-04',
      );
      expect(day).toEqual({
        date: '2026-07-04',
        published: 20,
        sold: 5,
        revenue: 1500,
      });
    });

    it('a soft-deleted venue disappears from rows, totals and locations', async () => {
      const { chain, owner } = await seedChain();
      const alive = await seedVenue(chain.id, 'Živi');
      const dead = await seedVenue(chain.id, 'Obrisani');
      await seedDay(alive.id, '2026-07-02', 500, statuses('COLLECTED', 5));
      await seedDay(dead.id, '2026-07-02', 500, statuses('COLLECTED', 5));
      await db
        .update(venues)
        .set({ deletedAt: new Date() })
        .where(eq(venues.id, dead.id));

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance?from=${FROM}&to=${TO}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.venues).toHaveLength(1);
      expect(res.body.totals.revenue).toBe(2500);
      expect(res.body.locations).toEqual({ active: 1, total: 1 });
    });

    it('a soft-deleted offer does not contribute to totals or the venue row', async () => {
      const { chain, owner } = await seedChain();
      const venue = await seedVenue(chain.id, 'Sa dve ponude');
      // live offer: 20 published @500, 5 collected → sold 5, revenue 2500.
      await seedDay(venue.id, '2026-07-02', 500, statuses('COLLECTED', 5));
      // soft-deleted offer: would add published 20, sold 6, revenue 5400 if it counted.
      const deleted = await seedDay(
        venue.id,
        '2026-07-03',
        900,
        statuses('COLLECTED', 6),
      );
      await db
        .update(dailyOffers)
        .set({ deletedAt: new Date() })
        .where(eq(dailyOffers.id, deleted.id));

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance?from=${FROM}&to=${TO}`,
      );
      expect(res.status).toBe(200);

      expect(res.body.totals.published).toBe(20);
      expect(res.body.totals.sold).toBe(5);
      expect(res.body.totals.revenue).toBe(2500);

      expect(res.body.venues).toHaveLength(1);
      const row = res.body.venues[0];
      expect(row.published).toBe(20);
      expect(row.sold).toBe(5);
      expect(row.revenue).toBe(2500);
    });

    it('single-venue chain: KPIs work, benchmark stays null (no unfair judgement)', async () => {
      const { chain, owner } = await seedChain();
      const only = await seedVenue(chain.id, 'Jedini');
      await seedDay(only.id, '2026-07-02', 500, statuses('COLLECTED', 4));

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance?from=${FROM}&to=${TO}`,
      );
      expect(res.status).toBe(200);
      const row = res.body.venues[0];
      expect(row.sellThroughRate).toBeCloseTo(0.2);
      expect(row.diffFromChainPp).toBeNull();
      expect(row.status).toBeNull();
      expect(
        res.body.alerts.filter(
          (alert: { kind: string }) =>
            alert.kind === 'SELL_THROUGH_BELOW_CHAIN' ||
            alert.kind === 'TOP_PERFORMER',
        ),
      ).toEqual([]);
    });

    it('idle venue is still listed', async () => {
      const { chain, owner } = await seedChain();
      const active = await seedVenue(chain.id, 'Aktivan');
      await seedVenue(chain.id, 'Neaktivan');
      await seedDay(active.id, '2026-07-02', 500, statuses('COLLECTED', 5));

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance?from=${FROM}&to=${TO}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.venues).toHaveLength(2);

      const idleRow = res.body.venues.find(
        (row: { name: string }) => row.name === 'Neaktivan',
      );
      expect({
        published: idleRow.published,
        sold: idleRow.sold,
        revenue: idleRow.revenue,
      }).toEqual({ published: 0, sold: 0, revenue: 0 });
      expect(idleRow.sellThroughRate).toBeNull();
      expect(idleRow.status).toBeNull();
      expect(idleRow.diffFromChainPp).toBeNull();
      expect(idleRow.deltas).toEqual({
        sold: null,
        revenue: null,
        sellThroughPp: null,
      });

      expect(res.body.locations).toEqual({ active: 1, total: 2 });
    });

    it('trend spans a month boundary with zero-filled consecutive dates', async () => {
      const { chain, owner } = await seedChain();
      await seedVenue(chain.id, 'M');

      const agent = await login(owner.email);
      const res = await agent.get(
        `/chains/${chain.id}/performance?from=2026-06-28&to=2026-07-03`,
      );
      expect(res.status).toBe(200);
      expect(
        res.body.trend.map((point: { date: string }) => point.date),
      ).toEqual([
        '2026-06-28',
        '2026-06-29',
        '2026-06-30',
        '2026-07-01',
        '2026-07-02',
        '2026-07-03',
      ]);
      expect(res.body.trend).toHaveLength(6);
      for (const point of res.body.trend as {
        published: number;
        sold: number;
        revenue: number;
      }[]) {
        expect(point.published).toBe(0);
        expect(point.sold).toBe(0);
        expect(point.revenue).toBe(0);
      }
    });

    it('validation: from>to and >366-day ranges are 400', async () => {
      const { chain, owner } = await seedChain();
      const agent = await login(owner.email);
      expect(
        (
          await agent.get(
            `/chains/${chain.id}/performance?from=2026-07-10&to=2026-07-01`,
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await agent.get(
            `/chains/${chain.id}/performance?from=2025-01-01&to=2026-07-01`,
          )
        ).status,
      ).toBe(400);
      expect(
        (await agent.get(`/chains/${chain.id}/performance?from=2026-07-01`))
          .status,
      ).toBe(400);
    });

    it('IDOR + guards on BOTH routes: foreign chain 404, venue role 403, anon 401, foreign venue 404', async () => {
      const { chain, owner, staff } = await seedChain();
      const { chain: other, owner: otherOwner } = await seedChain();
      const venue = await seedVenue(chain.id, 'Naš');
      const foreignVenue = await seedVenue(other.id, 'Tuđi');
      const range = `from=${FROM}&to=${TO}`;

      const otherAgent = await login(otherOwner.email);
      expect(
        (await otherAgent.get(`/chains/${chain.id}/performance?${range}`))
          .status,
      ).toBe(404);
      expect(
        (
          await otherAgent.get(
            `/chains/${chain.id}/performance/venues/${venue.id}?${range}`,
          )
        ).status,
      ).toBe(404);

      const staffAgent = await login(staff.email);
      expect(
        (await staffAgent.get(`/chains/${chain.id}/performance?${range}`))
          .status,
      ).toBe(403);
      expect(
        (
          await staffAgent.get(
            `/chains/${chain.id}/performance/venues/${venue.id}?${range}`,
          )
        ).status,
      ).toBe(403);

      const anon = request(app.getHttpServer());
      expect(
        (await anon.get(`/chains/${chain.id}/performance?${range}`)).status,
      ).toBe(401);
      expect(
        (
          await anon.get(
            `/chains/${chain.id}/performance/venues/${venue.id}?${range}`,
          )
        ).status,
      ).toBe(401);

      // Own chain in the path, but a venue belonging to another chain → 404.
      const ownerAgent = await login(owner.email);
      expect(
        (
          await ownerAgent.get(
            `/chains/${chain.id}/performance/venues/${foreignVenue.id}?${range}`,
          )
        ).status,
      ).toBe(404);
    });
  },
);
