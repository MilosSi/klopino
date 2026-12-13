import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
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
import { buyerValues } from './fixtures';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Buyer browse offers (e2e, DB, public)',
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
    async function seedOffer(
      type: 'BAKERY' | 'MARKET',
      status: 'PUBLISHED' | 'CLOSED',
      date: string,
      logoKey: string | null = null,
      endOffsetMs = 2 * 3600_000,
    ) {
      const pib = `81${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib, logoKey })
        .returning();
      if (!chain) throw new Error('chain');
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V',
          type,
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
          date,
          bagCountTotal: 5,
          bagCountRemaining: 5,
          price: 400,
          status,
          windowStartUtc: new Date(now - 3600_000),
          windowEndUtc: new Date(now + endOffsetMs),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return { venue, offer };
    }
    /** A second category line for an existing venue's day — same pickup window. */
    async function seedCategoryLine(
      venueId: string,
      date: string,
      category: 'STANDARD' | 'PREMIUM' | 'GURMAN',
      opts: { bags: number; price: number; endOffsetMs?: number },
    ) {
      const now = Date.now();
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          venueId,
          date,
          category,
          bagCountTotal: opts.bags,
          bagCountRemaining: opts.bags,
          price: opts.price,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now - 3600_000),
          windowEndUtc: new Date(now + (opts.endOffsetMs ?? 2 * 3600_000)),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return offer;
    }

    it('PUBLIC: returns today PUBLISHED offers with NO token; excludes CLOSED + other-day', async () => {
      await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
      await seedOffer('BAKERY', 'CLOSED', belgradeToday());
      await seedOffer('BAKERY', 'PUBLISHED', '2020-01-01');
      const res = await request(app.getHttpServer()).get('/offers');
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0].venue.lat).toBe(44);
      expect('bagCountTotal' in res.body[0]).toBe(false);
      // The would-be cancel deadline travels as data (windowStart − 2h).
      expect(new Date(res.body[0].cancellableUntil).getTime()).toBe(
        new Date(res.body[0].windowStartUtc).getTime() - 2 * 3600_000,
      );
    });

    it("O12: the venue's own bag description travels (null → app fallback)", async () => {
      const custom = await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
      await db
        .update(venues)
        .set({ bagDescription: 'Kifle, projice i pite od juče.' })
        .where(sql`id = ${custom.venue.id}`);
      await seedOffer('MARKET', 'PUBLISHED', belgradeToday());
      const res = await request(app.getHttpServer()).get('/offers');
      const withCustom = res.body.find(
        (offer: { venue: { type: string } }) => offer.venue.type === 'BAKERY',
      );
      const plain = res.body.find(
        (offer: { venue: { type: string } }) => offer.venue.type === 'MARKET',
      );
      expect(withCustom.venue.bagDescription).toBe(
        'Kifle, projice i pite od juče.',
      );
      expect(plain.venue.bagDescription).toBeNull();
    });

    it('S8: an offer whose pickup window ended disappears from browse', async () => {
      await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
      await seedOffer('BAKERY', 'PUBLISHED', belgradeToday(), null, -60_000);
      const res = await request(app.getHttpServer()).get('/offers');
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
    });

    it('deterministic no-location order: soonest-expiring window first', async () => {
      const late = await seedOffer(
        'BAKERY',
        'PUBLISHED',
        belgradeToday(),
        null,
        5 * 3600_000,
      );
      const soon = await seedOffer(
        'BAKERY',
        'PUBLISHED',
        belgradeToday(),
        null,
        1 * 3600_000,
      );
      const mid = await seedOffer(
        'BAKERY',
        'PUBLISHED',
        belgradeToday(),
        null,
        3 * 3600_000,
      );
      const res = await request(app.getHttpServer()).get('/offers');
      expect(res.status).toBe(200);
      expect(
        res.body.map(
          (group: { offers: { dailyOfferId: string }[] }) =>
            group.offers[0].dailyOfferId,
        ),
      ).toEqual([soon.offer.id, mid.offer.id, late.offer.id]);
    });

    describe('browse groups categories per venue', () => {
      it('a 2-category venue is ONE element (ladder order, priceFrom = min); a 1-category venue has offers.length 1', async () => {
        const multi = await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
        // STANDARD 3×400 (seedOffer makes 5 — trim to the spec numbers).
        await db
          .update(dailyOffers)
          .set({ bagCountTotal: 3, bagCountRemaining: 3 })
          .where(sql`id = ${multi.offer.id}`);
        const gurman = await seedCategoryLine(
          multi.venue.id,
          belgradeToday(),
          'GURMAN',
          { bags: 1, price: 800 },
        );
        const single = await seedOffer('MARKET', 'PUBLISHED', belgradeToday());

        const res = await request(app.getHttpServer()).get('/offers');
        expect(res.status).toBe(200);
        expect(res.body.length).toBe(2);

        const multiGroup = res.body.find(
          (group: { venue: { id: string } }) =>
            group.venue.id === multi.venue.id,
        );
        expect(multiGroup.priceFrom).toBe(400);
        expect(multiGroup.offers).toEqual([
          {
            dailyOfferId: multi.offer.id,
            category: 'STANDARD',
            price: 400,
            bagCountRemaining: 3,
          },
          {
            dailyOfferId: gurman.id,
            category: 'GURMAN',
            price: 800,
            bagCountRemaining: 1,
          },
        ]);
        // Window + the would-be cancel deadline live at the GROUP level.
        expect(typeof multiGroup.windowStartUtc).toBe('string');
        expect(typeof multiGroup.windowEndUtc).toBe('string');
        expect(new Date(multiGroup.cancellableUntil).getTime()).toBe(
          new Date(multiGroup.windowStartUtc).getTime() - 2 * 3600_000,
        );

        const singleGroup = res.body.find(
          (group: { venue: { id: string } }) =>
            group.venue.id === single.venue.id,
        );
        expect(singleGroup.offers.length).toBe(1);
        expect(singleGroup.priceFrom).toBe(400);
      });

      it('a sold-out category STAYS in offers with bagCountRemaining 0 (detail renders it disabled)', async () => {
        const { venue, offer } = await seedOffer(
          'BAKERY',
          'PUBLISHED',
          belgradeToday(),
        );
        await seedCategoryLine(venue.id, belgradeToday(), 'PREMIUM', {
          bags: 2,
          price: 600,
        });
        await db
          .update(dailyOffers)
          .set({ bagCountRemaining: 0 })
          .where(sql`id = ${offer.id}`);

        const res = await request(app.getHttpServer()).get('/offers');
        expect(res.status).toBe(200);
        expect(res.body.length).toBe(1);
        expect(res.body[0].offers).toEqual([
          {
            dailyOfferId: offer.id,
            category: 'STANDARD',
            price: 400,
            bagCountRemaining: 0,
          },
          expect.objectContaining({
            category: 'PREMIUM',
            bagCountRemaining: 2,
          }),
        ]);
        // priceFrom is the min over LIVE categories — the card must not
        // advertise a sold-out price („od 400" with only 600 left is a lie).
        expect(res.body[0].priceFrom).toBe(600);
      });
    });

    it('venue.logoUrl: null without a chain logo, a presigned URL with one', async () => {
      await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
      await seedOffer(
        'MARKET',
        'PUBLISHED',
        belgradeToday(),
        'chains/logo-test/logo.webp',
      );
      const res = await request(app.getHttpServer()).get('/offers');
      expect(res.status).toBe(200);
      const noLogo = res.body.find(
        (offer: { venue: { type: string } }) => offer.venue.type === 'BAKERY',
      );
      const withLogo = res.body.find(
        (offer: { venue: { type: string } }) => offer.venue.type === 'MARKET',
      );
      expect(noLogo.venue.logoUrl).toBeNull();
      expect(typeof withLogo.venue.logoUrl).toBe('string');
      expect(withLogo.venue.logoUrl).toContain('chains/logo-test/logo.webp');
    });

    it('type filter narrows results (no token)', async () => {
      await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
      await seedOffer('MARKET', 'PUBLISHED', belgradeToday());
      const res = await request(app.getHttpServer()).get('/offers?type=MARKET');
      expect(res.body.length).toBe(1);
      expect(res.body[0].venue.type).toBe('MARKET');
    });

    it('400 on a bad type (validation runs even though public)', async () => {
      expect(
        (await request(app.getHttpServer()).get('/offers?type=CAFE')).status,
      ).toBe(400);
    });

    it('a mid-day SUSPENDED/TERMINATED venue disappears from browse; reactivate brings it back', async () => {
      const { venue } = await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());

      // Published + serving venue → visible.
      expect(
        (await request(app.getHttpServer()).get('/offers')).body.length,
      ).toBe(1);

      // Suspend AFTER today's offer was published → gone immediately (the
      // serve-gate already refuses reservations; the listing must agree).
      await db
        .update(venues)
        .set({ status: 'SUSPENDED' })
        .where(sql`id = ${venue.id}`);
      expect(
        (await request(app.getHttpServer()).get('/offers')).body.length,
      ).toBe(0);

      // Reactivate → the still-PUBLISHED offer is instantly listed again.
      await db
        .update(venues)
        .set({ status: 'ACTIVE' })
        .where(sql`id = ${venue.id}`);
      expect(
        (await request(app.getHttpServer()).get('/offers')).body.length,
      ).toBe(1);

      // TERMINATED hides it just the same.
      await db
        .update(venues)
        .set({ status: 'TERMINATED' })
        .where(sql`id = ${venue.id}`);
      expect(
        (await request(app.getHttpServer()).get('/offers')).body.length,
      ).toBe(0);
    });

    async function seedBuyerRow() {
      const [buyer] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38161${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!buyer) throw new Error('buyer');
      return buyer;
    }
    /** N terminal reservations for a venue/offer (bulk), optionally each rated. */
    async function seedOutcomes(
      venueId: string,
      dailyOfferId: string,
      opts: {
        count: number;
        status: 'COLLECTED' | 'CANCELLED_BY_VENUE';
        stars?: number[];
      },
    ) {
      const buyer = await seedBuyerRow();
      const inserted = await db
        .insert(reservations)
        .values(
          Array.from({ length: opts.count }, (_, i) => ({
            dailyOfferId,
            venueId,
            buyerId: buyer.id,
            date: belgradeToday(),
            code: String(1000 + (seq * 100 + i)).slice(-4),
            status: opts.status,
            ...(opts.status === 'CANCELLED_BY_VENUE'
              ? { cancellationReason: 'VENUE_CLOSED' as const }
              : { collectedVia: 'BUYER_SWIPE' as const }),
          })),
        )
        .returning({ id: reservations.id });
      if (opts.stars) {
        await db.insert(ratings).values(
          opts.stars.map((stars, i) => {
            const r = inserted[i];
            if (!r) throw new Error('reservation for rating');
            return { reservationId: r.id, buyerId: buyer.id, venueId, stars };
          }),
        );
      }
      return inserted;
    }

    describe('O14: venue rating aggregate on browse', () => {
      it('average appears at 20 valid ratings (1 decimal), stays null at 19', async () => {
        const twenty = await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
        const nineteen = await seedOffer(
          'MARKET',
          'PUBLISHED',
          belgradeToday(),
        );
        // 12x5 + 8x4 = 4.6
        await seedOutcomes(twenty.venue.id, twenty.offer.id, {
          count: 20,
          status: 'COLLECTED',
          stars: [
            ...Array.from({ length: 12 }, () => 5),
            ...Array.from({ length: 8 }, () => 4),
          ],
        });
        await seedOutcomes(nineteen.venue.id, nineteen.offer.id, {
          count: 19,
          status: 'COLLECTED',
          stars: Array.from({ length: 19 }, () => 5),
        });
        const res = await request(app.getHttpServer()).get('/offers');
        expect(res.status).toBe(200);
        const withAvg = res.body.find(
          (offer: { venue: { type: string } }) => offer.venue.type === 'BAKERY',
        );
        const under = res.body.find(
          (offer: { venue: { type: string } }) => offer.venue.type === 'MARKET',
        );
        expect(withAvg.venue.rating).toEqual({ avg: 4.6, count: 20 });
        expect(under.venue.rating).toBeNull();
      });

      it('validity is derived from the CURRENT reservation status (no-show drops a rating, restore returns it)', async () => {
        const { venue, offer } = await seedOffer(
          'BAKERY',
          'PUBLISHED',
          belgradeToday(),
        );
        const rows = await seedOutcomes(venue.id, offer.id, {
          count: 20,
          status: 'COLLECTED',
          stars: Array.from({ length: 20 }, () => 5),
        });
        const flipped = rows[0];
        if (!flipped) throw new Error('row');
        // The venue marks a no-show AFTER the buyer already rated — the rating
        // row stays, but it stops counting (and 19 < public min -> null).
        await db
          .update(reservations)
          .set({ status: 'NO_SHOW' })
          .where(sql`id = ${flipped.id}`);
        const hidden = await request(app.getHttpServer()).get('/offers');
        expect(hidden.body[0].venue.rating).toBeNull();
        // A dispute resolved in the buyer's favor restores COLLECTED — the
        // same rating silently counts again. Nothing was ever mutated.
        await db
          .update(reservations)
          .set({ status: 'COLLECTED' })
          .where(sql`id = ${flipped.id}`);
        const restored = await request(app.getHttpServer()).get('/offers');
        expect(restored.body[0].venue.rating).toEqual({ avg: 5, count: 20 });
      });
    });

    describe('O15: reliable badge on browse', () => {
      it('earned at 50 collected with a clean window; denied at 49', async () => {
        const big = await seedOffer('BAKERY', 'PUBLISHED', belgradeToday());
        const small = await seedOffer('MARKET', 'PUBLISHED', belgradeToday());
        await seedOutcomes(big.venue.id, big.offer.id, {
          count: 50,
          status: 'COLLECTED',
        });
        await seedOutcomes(small.venue.id, small.offer.id, {
          count: 49,
          status: 'COLLECTED',
        });
        const res = await request(app.getHttpServer()).get('/offers');
        const bigCard = res.body.find(
          (offer: { venue: { type: string } }) => offer.venue.type === 'BAKERY',
        );
        const smallCard = res.body.find(
          (offer: { venue: { type: string } }) => offer.venue.type === 'MARKET',
        );
        expect(bigCard.venue.reliable).toBe(true);
        expect(smallCard.venue.reliable).toBe(false);
      });

      it('denied when recent venue cancels reach the threshold (2 in 52)', async () => {
        const { venue, offer } = await seedOffer(
          'BAKERY',
          'PUBLISHED',
          belgradeToday(),
        );
        await seedOutcomes(venue.id, offer.id, {
          count: 50,
          status: 'COLLECTED',
        });
        await seedOutcomes(venue.id, offer.id, {
          count: 2,
          status: 'CANCELLED_BY_VENUE',
        });
        const res = await request(app.getHttpServer()).get('/offers');
        expect(res.body[0].venue.reliable).toBe(false);
      });
    });
  },
);
