import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  chains,
  dailyOffers,
  offerTemplateLines,
  offerTemplates,
  userVenues,
  users,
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
  'Venue daily-offer read (e2e, DB)',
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

    const today = () =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(
        new Date(),
      );

    let seq = 0;
    async function seedVenueWithOwner() {
      const pib = `95${String(seq++).padStart(6, '0')}`;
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
          email: `do${seq}@x.test`,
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

    async function seedStaff(chainId: string, venueId: string) {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [staff] = await db
        .insert(users)
        .values({
          chainId,
          email: `ds${seq++}@x.test`,
          passwordHash,
          name: 'S',
          role: 'VENUE_STAFF',
        })
        .returning();
      if (!staff) throw new Error('staff');
      await db.insert(userVenues).values({ userId: staff.id, venueId });
      return staff;
    }

    async function seedOffer(venueId: string, date: string) {
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date,
          bagCountTotal: 5,
          bagCountRemaining: 3,
          price: 400,
          windowStartUtc: new Date(Date.now() - 3600_000),
          windowEndUtc: new Date(Date.now() + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return offer;
    }

    async function loginAgent(email: string) {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password: 'pw' });
      return agent;
    }

    it("returns today's offer with the venue-facing shape (no templateId leak)", async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const offer = await seedOffer(venue.id, today());
      const agent = await loginAgent(owner.email);

      const res = await agent.get(`/venues/${venue.id}/daily-offers`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({
        id: offer.id,
        venueId: venue.id,
        category: 'STANDARD',
        date: today(),
        bagCountTotal: 5,
        bagCountRemaining: 3,
        price: 400,
        status: 'PUBLISHED',
      });
      expect(res.body[0]).not.toHaveProperty('templateId');
      expect(res.body[0]).not.toHaveProperty('createdAt');
    });

    it('returns [] when the venue has no offer for the date', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await loginAgent(owner.email);
      const res = await agent.get(`/venues/${venue.id}/daily-offers`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('filters by ?date= (an explicit other day)', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      await seedOffer(venue.id, '2026-01-15');
      const agent = await loginAgent(owner.email);

      const hit = await agent.get(
        `/venues/${venue.id}/daily-offers?date=2026-01-15`,
      );
      expect(hit.status).toBe(200);
      expect(hit.body).toHaveLength(1);

      const miss = await agent.get(
        `/venues/${venue.id}/daily-offers?date=2026-01-16`,
      );
      expect(miss.body).toEqual([]);
    });

    it('VENUE_STAFF assigned to the venue can read it', async () => {
      const { chain, venue } = await seedVenueWithOwner();
      await seedOffer(venue.id, today());
      const staff = await seedStaff(chain.id, venue.id);
      const agent = await loginAgent(staff.email);
      const res = await agent.get(`/venues/${venue.id}/daily-offers`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });

    it('IDOR: owner A gets 404 for venue B (existence not leaked)', async () => {
      const a = await seedVenueWithOwner();
      const b = await seedVenueWithOwner();
      await seedOffer(b.venue.id, today());
      const agentA = await loginAgent(a.owner.email);
      const res = await agentA.get(`/venues/${b.venue.id}/daily-offers`);
      expect(res.status).toBe(404);
    });

    // ── Ad-hoc "objavi danas" (POST /venues/:venueId/daily-offers) ──────────

    async function seedChainTemplate(
      chainId: string,
      overrides: Record<string, unknown> = {},
      lines: Array<{
        category: 'STANDARD' | 'PREMIUM' | 'GURMAN';
        bagCount: number;
        price: number;
      }> = [{ category: 'STANDARD', bagCount: 3, price: 400 }],
    ) {
      const [tpl] = await db
        .insert(offerTemplates)
        .values({
          chainId,
          daysOfWeek: [1], // Mondays only — the ad-hoc publish must ignore this
          windowStartLocal: '00:05',
          windowEndLocal: '23:59',
          ...overrides,
        })
        .returning();
      if (!tpl) throw new Error('template');
      // A template sells only through its lines — every seed carries some.
      await db
        .insert(offerTemplateLines)
        .values(lines.map((line) => ({ templateId: tpl.id, ...line })));
      return tpl;
    }

    it('publishes TODAY from the effective template even off-schedule; staff may too', async () => {
      const { chain, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id);
      const staff = await seedStaff(chain.id, venue.id);
      const agent = await loginAgent(staff.email);

      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(res.status).toBe(201);
      // The publish response is an ARRAY — one offer per template line.
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({
        venueId: venue.id,
        category: 'STANDARD',
        date: today(),
        bagCountTotal: 3,
        bagCountRemaining: 3,
        price: 400,
        status: 'PUBLISHED',
      });
    });

    it('ignores the removed legacy bagCountTotal and rejects a duplicate with a stable code', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id);
      const agent = await loginAgent(owner.email);

      // The legacy top-level count is stripped by the schema — the template
      // line's count (3) publishes, never the stray 7.
      const first = await agent
        .post(`/venues/${venue.id}/daily-offers`)
        .send({ bagCountTotal: 7 });
      expect(first.status).toBe(201);
      expect(first.body[0].bagCountTotal).toBe(3);

      const dup = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('DAILY_OFFER_ALREADY_PUBLISHED');
    });

    // ── per-category publish ────────────────────────────────────────

    it('default publish (no body): one offer per template line, priced per line', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id, {}, [
        { category: 'STANDARD', bagCount: 3, price: 400 },
        { category: 'GURMAN', bagCount: 1, price: 800 },
      ]);
      const agent = await loginAgent(owner.email);

      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(res.status).toBe(201);
      expect(res.body).toHaveLength(2);
      const byCategory = new Map(
        (res.body as Array<{ category: string }>).map((o) => [o.category, o]),
      );
      expect(byCategory.get('STANDARD')).toMatchObject({
        bagCountTotal: 3,
        bagCountRemaining: 3,
        price: 400,
        status: 'PUBLISHED',
      });
      expect(byCategory.get('GURMAN')).toMatchObject({
        bagCountTotal: 1,
        bagCountRemaining: 1,
        price: 800,
        status: 'PUBLISHED',
      });
    });

    it('counts override per category; a 0 count SKIPS that category', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id, {}, [
        { category: 'STANDARD', bagCount: 3, price: 400 },
        { category: 'GURMAN', bagCount: 1, price: 800 },
      ]);
      const agent = await loginAgent(owner.email);

      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({
        counts: [
          { category: 'STANDARD', bagCountTotal: 5 },
          { category: 'GURMAN', bagCountTotal: 0 },
        ],
      });
      expect(res.status).toBe(201);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({
        category: 'STANDARD',
        bagCountTotal: 5,
        bagCountRemaining: 5,
        status: 'PUBLISHED',
      });
      const rows = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.venueId, venue.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.category).toBe('STANDARD');
    });

    it('409 DAILY_OFFER_BAG_CATEGORY_NOT_IN_TEMPLATE when counts name a category the template lacks', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id);
      const agent = await loginAgent(owner.email);

      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({
        counts: [{ category: 'PREMIUM', bagCountTotal: 2 }],
      });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DAILY_OFFER_BAG_CATEGORY_NOT_IN_TEMPLATE');
      expect(
        await db
          .select()
          .from(dailyOffers)
          .where(eq(dailyOffers.venueId, venue.id)),
      ).toHaveLength(0);
    });

    it('multi-line publish when offers already exist → 409 DAILY_OFFER_ALREADY_PUBLISHED', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id, {}, [
        { category: 'STANDARD', bagCount: 3, price: 400 },
        { category: 'GURMAN', bagCount: 1, price: 800 },
      ]);
      const agent = await loginAgent(owner.email);

      expect(
        (await agent.post(`/venues/${venue.id}/daily-offers`).send({})).status,
      ).toBe(201);
      const dup = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('DAILY_OFFER_ALREADY_PUBLISHED');
    });

    it('the venue offers list carries category per row (both categories visible)', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id, {}, [
        { category: 'STANDARD', bagCount: 3, price: 400 },
        { category: 'PREMIUM', bagCount: 2, price: 600 },
      ]);
      const agent = await loginAgent(owner.email);
      await agent.post(`/venues/${venue.id}/daily-offers`).send({});

      const res = await agent.get(`/venues/${venue.id}/daily-offers`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      const categories = (res.body as Array<{ category: string }>).map(
        (o) => o.category,
      );
      expect(new Set(categories)).toEqual(new Set(['STANDARD', 'PREMIUM']));
    });

    it("409 DAILY_OFFER_WINDOW_PASSED when today's window already ended", async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id, {
        windowStartLocal: '00:01',
        windowEndLocal: '00:02',
      });
      const agent = await loginAgent(owner.email);
      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DAILY_OFFER_WINDOW_PASSED');
    });

    it('409 DAILY_OFFER_VENUE_PAUSED while the owner pause is on; VENUE_NOT_SERVING when deactivated', async () => {
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id);
      const agent = await loginAgent(owner.email);

      await db
        .update(venues)
        .set({ publishingPaused: true })
        .where(eq(venues.id, venue.id));
      const paused = await agent
        .post(`/venues/${venue.id}/daily-offers`)
        .send({});
      expect(paused.status).toBe(409);
      expect(paused.body.code).toBe('DAILY_OFFER_VENUE_PAUSED');

      await db
        .update(venues)
        .set({ publishingPaused: false, deactivated: true })
        .where(eq(venues.id, venue.id));
      const gone = await agent
        .post(`/venues/${venue.id}/daily-offers`)
        .send({});
      expect(gone.status).toBe(409);
      expect(gone.body.code).toBe('VENUE_NOT_SERVING');
    });

    it('409 DAILY_OFFER_NO_TEMPLATE when the venue has nothing to publish from', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await loginAgent(owner.email);
      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DAILY_OFFER_NO_TEMPLATE');
    });

    it('IDOR: owner A cannot publish for venue B (404); 400 on bad count; 401 unauthenticated', async () => {
      const a = await seedVenueWithOwner();
      const b = await seedVenueWithOwner();
      await seedChainTemplate(a.chain.id);
      const agentA = await loginAgent(a.owner.email);
      expect(
        (await agentA.post(`/venues/${b.venue.id}/daily-offers`).send({}))
          .status,
      ).toBe(404);
      expect(
        (
          await agentA
            .post(`/venues/${a.venue.id}/daily-offers`)
            .send({ counts: [] })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer())
            .post(`/venues/${a.venue.id}/daily-offers`)
            .send({})
        ).status,
      ).toBe(401);
    });

    // ── FIRST_PUBLISH trial trigger on the ad-hoc publish path ──────

    async function venueTrialEnd(venueId: string): Promise<Date | null> {
      const [row] = await db
        .select({ trialEndsAt: venues.trialEndsAt })
        .from(venues)
        .where(eq(venues.id, venueId));
      if (!row) throw new Error('venue');
      return row.trialEndsAt;
    }

    it('the first „objavi danas" starts the trial at now + chain.trialDays', async () => {
      const DAY_MS = 86_400_000;
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id);
      expect(chain.trialStartMode).toBe('FIRST_PUBLISH'); // DB default
      expect(await venueTrialEnd(venue.id)).toBeNull();
      const agent = await loginAgent(owner.email);

      const before = Date.now();
      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      const after = Date.now();
      expect(res.status).toBe(201);

      const started = await venueTrialEnd(venue.id);
      expect(started).not.toBeNull();
      expect(started?.getTime()).toBeGreaterThanOrEqual(
        before + chain.trialDays * DAY_MS - 60_000,
      );
      expect(started?.getTime()).toBeLessThanOrEqual(
        after + chain.trialDays * DAY_MS + 60_000,
      );
    });

    it('an already-started trial is never overwritten by „objavi danas" (set-if-null)', async () => {
      const existing = new Date('2026-02-03T04:05:06Z');
      const { chain, owner, venue } = await seedVenueWithOwner();
      await seedChainTemplate(chain.id);
      await db
        .update(venues)
        .set({ trialEndsAt: existing })
        .where(eq(venues.id, venue.id));
      const agent = await loginAgent(owner.email);

      const res = await agent.post(`/venues/${venue.id}/daily-offers`).send({});
      expect(res.status).toBe(201);
      expect((await venueTrialEnd(venue.id))?.getTime()).toBe(
        existing.getTime(),
      );
    });

    it('400 on a malformed date; 401 unauthenticated', async () => {
      const { owner, venue } = await seedVenueWithOwner();
      const agent = await loginAgent(owner.email);
      expect(
        (await agent.get(`/venues/${venue.id}/daily-offers?date=danas`)).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer()).get(
            `/venues/${venue.id}/daily-offers`,
          )
        ).status,
      ).toBe(401);
    });
  },
);
