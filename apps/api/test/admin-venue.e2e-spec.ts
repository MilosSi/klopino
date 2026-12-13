import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  auditEvents,
  buyers,
  chains,
  dailyOffers,
  disputes,
  priorityTokens,
  pushEvents,
  reservationEvents,
  reservations,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Admin venue: lifecycle + metrics + serve-gate (e2e, DB)',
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
        'disputes',
        'audit_events',
        'push_events',
        'priority_tokens',
      ]);
    });

    let seq = 0;
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }
    async function seedAdminToken() {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [admin] = await db
        .insert(users)
        .values({
          email: `admin${seq++}@x.test`,
          passwordHash,
          name: 'A',
          role: 'ADMIN',
          chainId: null,
        })
        .returning();
      if (!admin) throw new Error('admin');
      return {
        id: admin.id,
        token: tokens.signAccess({ sub: admin.id, kind: 'USER' }),
      };
    }
    async function seedChainOwnerToken() {
      const pib = `85${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [u] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `o${seq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!u) throw new Error('user');
      return tokens.signAccess({ sub: u.id, kind: 'USER' });
    }
    async function seedBuyer() {
      const [b] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!b) throw new Error('buyer');
      return {
        id: b.id,
        token: tokens.signAccess({ sub: b.id, kind: 'BUYER' }),
      };
    }
    async function seedVenue(
      status: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'TERMINATED',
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
          status,
        })
        .returning();
      if (!venue) throw new Error('venue');
      return venue;
    }
    async function seedPublishedOffer(venueId: string, remaining = 4) {
      const now = Date.now();
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date: belgradeToday(),
          bagCountTotal: 5,
          bagCountRemaining: remaining,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now + 3600_000),
          windowEndUtc: new Date(now + 2 * 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return offer;
    }

    it('suspend → SUSPENDED + audit; suspend again is idempotent (still SUSPENDED)', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('ACTIVE');

      const res = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/suspend`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Repeated violations.' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('SUSPENDED');

      const [v1] = await db
        .select({ status: venues.status })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(v1?.status).toBe('SUSPENDED');

      const audits1 = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, venue.id));
      expect(audits1.length).toBe(1);
      expect(audits1[0]?.action).toBe('VENUE_SUSPEND');
      expect(audits1[0]?.actorUserId).toBe(admin.id);

      // Idempotent re-suspend: 200, still SUSPENDED.
      const again = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/suspend`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(again.status).toBe(200);
      expect(again.body.status).toBe('SUSPENDED');
    });

    it('reactivate SUSPENDED → ACTIVE + audit; reactivate ACTIVE → 409', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('SUSPENDED');

      const res = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/reactivate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ACTIVE');

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, venue.id));
      expect(audits.length).toBe(1);
      expect(audits[0]?.action).toBe('VENUE_REACTIVATE');

      // Reactivating an already-ACTIVE venue → 409 VENUE_NOT_SUSPENDED.
      const bad = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/reactivate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(bad.status).toBe(409);
      expect(bad.body.code).toBe('VENUE_NOT_SUSPENDED');
    });

    it('suspend → reactivate never touches trialEndsAt', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('ACTIVE');
      // A known PAST trial end: if reactivate (wrongly) restarted the trial,
      // the value would jump into the future — assert it stays byte-identical.
      const existing = new Date('2026-02-03T04:05:06Z');
      await db
        .update(venues)
        .set({ trialEndsAt: existing })
        .where(eq(venues.id, venue.id));

      const suspended = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/suspend`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Pause.' });
      expect(suspended.status).toBe(200);
      const reactivated = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/reactivate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(reactivated.status).toBe(200);

      const [row] = await db
        .select({ trialEndsAt: venues.trialEndsAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(row?.trialEndsAt?.getTime()).toBe(existing.getTime());
    });

    it('terminate → TERMINATED + audit; reactivate/suspend after terminate → 409', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('ACTIVE');

      const res = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/terminate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Closed for good.' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('TERMINATED');

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, venue.id));
      expect(audits.length).toBe(1);
      expect(audits[0]?.action).toBe('VENUE_TERMINATE');

      // Reactivate after terminate → 409 (not suspended; terminated is final).
      const react = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/reactivate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(react.status).toBe(409);
      expect(react.body.code).toBe('VENUE_TERMINATED');

      // Suspend after terminate → 409 VENUE_TERMINATED (final).
      const susp = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/suspend`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(susp.status).toBe(409);
      expect(susp.body.code).toBe('VENUE_TERMINATED');
    });

    it('terminate is idempotent (TERMINATED → TERMINATED → 200)', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('TERMINATED');
      const res = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/terminate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('TERMINATED');
    });

    // ---- terminate cancels active reservations + notifies buyers ----

    /** A reservation with ITS OWN offer window (deadlines depend on the window). */
    async function seedReservationWindowed(
      venueId: string,
      window: { startUtc: Date; endUtc: Date },
      status: 'RESERVED' | 'COLLECTED' | 'CANCELLED_ON_TIME' = 'RESERVED',
    ) {
      const buyer = await seedBuyer();
      // One offer per (venue, date) — give every seeded reservation its own
      // Belgrade date so the daily_offers_venue_day unique never trips. The
      // deadline math reads the offer WINDOW, never this date.
      const date = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date(Date.now() - seq * 24 * 3600_000));
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date,
          bagCountTotal: 5,
          bagCountRemaining: 4,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: window.startUtc,
          windowEndUtc: window.endUtc,
        })
        .returning();
      if (!offer) throw new Error('offer');
      const [reservation] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId,
          buyerId: buyer.id,
          date,
          code: String(1000 + seq++).slice(-4),
          status,
        })
        .returning();
      if (!reservation) throw new Error('reservation');
      return { reservation, offer, buyer };
    }

    async function statusOf(reservationId: string) {
      const [row] = await db
        .select({
          status: reservations.status,
          cancellationReason: reservations.cancellationReason,
        })
        .from(reservations)
        .where(eq(reservations.id, reservationId));
      if (!row) throw new Error('reservation row');
      return row;
    }

    it('terminate cancels active reservations via the venue-cancel pipeline: statuses, O13 token, pushes, inventory, audit count', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('ACTIVE');
      const now = Date.now();
      // Before the buyer's own cancel cutoff (windowStart − 2h is still ahead).
      const early = await seedReservationWindowed(venue.id, {
        startUtc: new Date(now + 3 * 3600_000),
        endUtc: new Date(now + 4 * 3600_000),
      });
      // Past the buyer's cancel cutoff → the cancel earns an O13 token.
      const late = await seedReservationWindowed(venue.id, {
        startUtc: new Date(now + 3600_000),
        endUtc: new Date(now + 2 * 3600_000),
      });
      const collected = await seedReservationWindowed(
        venue.id,
        {
          startUtc: new Date(now - 3600_000),
          endUtc: new Date(now + 3600_000),
        },
        'COLLECTED',
      );
      const buyerCancelled = await seedReservationWindowed(
        venue.id,
        {
          startUtc: new Date(now + 3 * 3600_000),
          endUtc: new Date(now + 4 * 3600_000),
        },
        'CANCELLED_ON_TIME',
      );

      const res = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/terminate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Ugovor raskinut.' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('TERMINATED');

      // Both RESERVED are venue-cancelled; terminal/cancelled rows untouched.
      expect(await statusOf(early.reservation.id)).toEqual({
        status: 'CANCELLED_BY_VENUE',
        cancellationReason: 'VENUE_CLOSED',
      });
      expect(await statusOf(late.reservation.id)).toEqual({
        status: 'CANCELLED_BY_VENUE',
        cancellationReason: 'VENUE_CLOSED',
      });
      expect((await statusOf(collected.reservation.id)).status).toBe(
        'COLLECTED',
      );
      expect((await statusOf(buyerCancelled.reservation.id)).status).toBe(
        'CANCELLED_ON_TIME',
      );

      // Inventory restored through the SAME pipeline (4 → 5 on each cancel).
      const [earlyOffer] = await db
        .select({ remaining: dailyOffers.bagCountRemaining })
        .from(dailyOffers)
        .where(eq(dailyOffers.id, early.offer.id));
      expect(earlyOffer?.remaining).toBe(5);

      // O13: ONLY the past-cutoff cancel earned a priority token.
      const tokens = await db.select().from(priorityTokens);
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.sourceReservationId).toBe(late.reservation.id);
      expect(tokens[0]?.source).toBe('LATE_VENUE_CANCEL');

      // VENUE_CANCELLED push ledger rows for exactly the two cancelled.
      const pushes = await db
        .select({ subjectId: pushEvents.subjectId })
        .from(pushEvents)
        .where(eq(pushEvents.kind, 'VENUE_CANCELLED'));
      expect(pushes.map((p) => p.subjectId).sort()).toEqual(
        [early.reservation.id, late.reservation.id].sort(),
      );

      // The append-only event rows carry the ADMIN actor (admin-driven cancel).
      const events = await db
        .select({
          reservationId: reservationEvents.reservationId,
          actor: reservationEvents.actor,
        })
        .from(reservationEvents)
        .where(
          and(
            eq(reservationEvents.event, 'VENUE_CANCEL'),
            inArray(reservationEvents.reservationId, [
              early.reservation.id,
              late.reservation.id,
            ]),
          ),
        );
      expect(events).toHaveLength(2);
      expect(events.every((e) => e.actor === 'ADMIN')).toBe(true);

      // Audit payload carries the cancel count next to the reason.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, venue.id),
            eq(auditEvents.action, 'VENUE_TERMINATE'),
          ),
        );
      expect(audits).toHaveLength(1);
      expect(audits[0]?.payload).toMatchObject({
        reason: 'Ugovor raskinut.',
        cancelledReservationCount: 2,
      });
    });

    it('re-terminate is idempotent: no double-cancel, no new pushes, no new tokens', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('ACTIVE');
      const now = Date.now();
      const late = await seedReservationWindowed(venue.id, {
        startUtc: new Date(now + 3600_000),
        endUtc: new Date(now + 2 * 3600_000),
      });

      const first = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/terminate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(first.status).toBe(200);
      const again = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/terminate`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(again.status).toBe(200);
      expect(again.body.status).toBe('TERMINATED');

      expect((await statusOf(late.reservation.id)).status).toBe(
        'CANCELLED_BY_VENUE',
      );
      // Exactly one push ledger row and one token — the rerun added nothing.
      const pushes = await db
        .select()
        .from(pushEvents)
        .where(eq(pushEvents.kind, 'VENUE_CANCELLED'));
      expect(pushes).toHaveLength(1);
      expect(await db.select().from(priorityTokens)).toHaveLength(1);
      // Inventory restored exactly once (4 → 5, not 6).
      const [offer] = await db
        .select({ remaining: dailyOffers.bagCountRemaining })
        .from(dailyOffers)
        .where(eq(dailyOffers.id, late.offer.id));
      expect(offer?.remaining).toBe(5);
    });

    it('lifecycle on a missing venue → 404', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .patch(`/admin/venues/00000000-0000-7000-8000-0000000000ff/suspend`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(res.status).toBe(404);
    });

    it('serve-gate: SUSPENDED venue blocks RESERVE (409 VENUE_NOT_SERVING)', async () => {
      const buyer = await seedBuyer();
      const venue = await seedVenue('SUSPENDED');
      const offer = await seedPublishedOffer(venue.id);

      const res = await request(app.getHttpServer())
        .post(`/reservations`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('VENUE_NOT_SERVING');
    });

    it('serve-gate: an owner-DEACTIVATED venue blocks RESERVE (409 VENUE_NOT_SERVING)', async () => {
      const buyer = await seedBuyer();
      const venue = await seedVenue('ACTIVE');
      await db
        .update(venues)
        .set({ deactivated: true })
        .where(eq(venues.id, venue.id));
      const offer = await seedPublishedOffer(venue.id);

      const res = await request(app.getHttpServer())
        .post(`/reservations`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('VENUE_NOT_SERVING');
    });

    it('serve-gate: ONBOARDING venue still serves (RESERVE succeeds)', async () => {
      const buyer = await seedBuyer();
      const venue = await seedVenue('ONBOARDING');
      const offer = await seedPublishedOffer(venue.id);

      const res = await request(app.getHttpServer())
        .post(`/reservations`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('RESERVED');
    });

    it('serve-gate: ACTIVE venue still serves (RESERVE succeeds)', async () => {
      const buyer = await seedBuyer();
      const venue = await seedVenue('ACTIVE');
      const offer = await seedPublishedOffer(venue.id);

      const res = await request(app.getHttpServer())
        .post(`/reservations`)
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('RESERVED');
    });

    it('metrics: noShowRate + provenFalseNoShows derived from reservations/disputes', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const venue = await seedVenue('ACTIVE');
      const offer = await seedPublishedOffer(venue.id);
      const today = belgradeToday();

      // 4 terminal reservations: 2 NO_SHOW, 2 COLLECTED → noShowRate = 0.5.
      const statuses = [
        'NO_SHOW',
        'NO_SHOW',
        'COLLECTED',
        'COLLECTED',
      ] as const;
      const reservationIds: string[] = [];
      for (let i = 0; i < statuses.length; i++) {
        const [r] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: String(1000 + i).padStart(4, '0'),
            status: statuses[i],
          })
          .returning();
        if (!r) throw new Error('reservation');
        reservationIds.push(r.id);
      }
      // One dispute RESOLVED_BUYER (a proven false no-show) on a NO_SHOW res.
      const [firstReservationId] = reservationIds;
      if (!firstReservationId) throw new Error('reservationIds empty');
      await db.insert(disputes).values({
        reservationId: firstReservationId,
        status: 'RESOLVED_BUYER',
        openedAt: new Date(),
      });

      const res = await request(app.getHttpServer())
        .get(`/admin/venues/${venue.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.metrics.noShowRate).toBeCloseTo(0.5, 5);
      expect(res.body.metrics.provenFalseNoShows).toBe(1);
      expect(res.body.metrics.autoResolved).toBe(0);
      expect(typeof res.body.metrics.networkAvg).toBe('number');
    });

    // ---- paginated list envelope (metrics live on /admin/metrics) ----

    async function seedNamedVenue(opts: {
      venueName: string;
      chainName: string;
      chainPib?: string;
      status?: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
    }) {
      const chainPib = opts.chainPib ?? `87${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({
          name: opts.chainName,
          pib: chainPib,
          registrationNumber: chainPib,
        })
        .returning();
      if (!chain) throw new Error('chain');
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: opts.venueName,
          type: 'BAKERY',
          address: `Adresa ${opts.venueName}`,
          lat: 44,
          lng: 20,
          status: opts.status ?? 'ACTIVE',
        })
        .returning();
      if (!venue) throw new Error('venue');
      return { chain, venue };
    }

    it('list: envelope with chain fields, name asc default, NO metrics in items', async () => {
      const admin = await seedAdminToken();
      await seedNamedVenue({ venueName: 'Centar', chainName: 'Lanac B' });
      const a = await seedNamedVenue({
        venueName: 'Ada',
        chainName: 'Lanac A',
      });
      await seedNamedVenue({ venueName: 'Zvezdara', chainName: 'Lanac C' });

      const res = await request(app.getHttpServer())
        .get('/admin/venues')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(3);
      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(12);
      expect(res.body.items.map((v: { name: string }) => v.name)).toEqual([
        'Ada',
        'Centar',
        'Zvezdara',
      ]);
      const first = res.body.items[0];
      expect(first.id).toBe(a.venue.id);
      expect(first.chainId).toBe(a.chain.id);
      expect(first.chainName).toBe('Lanac A');
      expect(first.address).toBe('Adresa Ada');
      expect(first.status).toBe('ACTIVE');
      expect(typeof first.createdAt).toBe('string');
      // Metrics moved OFF the list — the anti-fraud Pregled owns them.
      expect(first.metrics).toBeUndefined();
      expect(res.body.statusCounts).toEqual({
        ACTIVE: 3,
        ONBOARDING: 0,
        SUSPENDED: 0,
        TERMINATED: 0,
      });
    });

    it('list: q matches venue name, chain name and chain PIB (ilike) — the legal entity PIB', async () => {
      const admin = await seedAdminToken();
      const target = await seedNamedVenue({
        venueName: 'Pekara Dorćol',
        chainName: 'Zlatni Klas',
        chainPib: '111222333',
      });
      await seedNamedVenue({ venueName: 'Mlečni', chainName: 'Imlek Shop' });

      for (const q of ['dorćol', 'zlatni', '11122']) {
        const res = await request(app.getHttpServer())
          .get(`/admin/venues?q=${encodeURIComponent(q)}`)
          .set('authorization', `Bearer ${admin.token}`);
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        expect(res.body.items[0].id).toBe(target.venue.id);
      }
    });

    it('list: status filter narrows items/total; statusCounts stay the pills for all statuses', async () => {
      const admin = await seedAdminToken();
      await seedNamedVenue({ venueName: 'A1', chainName: 'L1' });
      const suspended = await seedNamedVenue({
        venueName: 'S1',
        chainName: 'L2',
        status: 'SUSPENDED',
      });
      await seedNamedVenue({
        venueName: 'T1',
        chainName: 'L3',
        status: 'TERMINATED',
      });
      await seedNamedVenue({
        venueName: 'O1',
        chainName: 'L4',
        status: 'ONBOARDING',
      });

      const res = await request(app.getHttpServer())
        .get('/admin/venues?status=SUSPENDED')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items.map((v: { id: string }) => v.id)).toEqual([
        suspended.venue.id,
      ]);
      // The pills always show the full per-status picture (under q/chainId only).
      expect(res.body.statusCounts).toEqual({
        ACTIVE: 1,
        ONBOARDING: 1,
        SUSPENDED: 1,
        TERMINATED: 1,
      });
    });

    it('list: chainId filter keeps only that chain’s venues', async () => {
      const admin = await seedAdminToken();
      const a = await seedNamedVenue({ venueName: 'A', chainName: 'LA' });
      const [second] = await db
        .insert(venues)
        .values({
          chainId: a.chain.id,
          name: 'A2',
          type: 'BAKERY',
          address: 'x',
          lat: 44,
          lng: 20,
          pib: `88${String(seq++).padStart(6, '0')}`,
          status: 'ACTIVE',
        })
        .returning();
      if (!second) throw new Error('venue');
      await seedNamedVenue({ venueName: 'B', chainName: 'LB' });

      const res = await request(app.getHttpServer())
        .get(`/admin/venues?chainId=${a.chain.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      expect(res.body.items.map((v: { chainId: string }) => v.chainId)).toEqual(
        [a.chain.id, a.chain.id],
      );
    });

    it('list: pagination + createdAt desc ordering', async () => {
      const admin = await seedAdminToken();
      const v1 = await seedNamedVenue({ venueName: 'P1', chainName: 'L1' });
      const v2 = await seedNamedVenue({ venueName: 'P2', chainName: 'L2' });
      const v3 = await seedNamedVenue({ venueName: 'P3', chainName: 'L3' });
      // Deterministic createdAt ordering regardless of insert timing.
      await db
        .update(venues)
        .set({ createdAt: new Date('2026-07-01T10:00:00Z') })
        .where(eq(venues.id, v1.venue.id));
      await db
        .update(venues)
        .set({ createdAt: new Date('2026-07-02T10:00:00Z') })
        .where(eq(venues.id, v2.venue.id));
      await db
        .update(venues)
        .set({ createdAt: new Date('2026-07-03T10:00:00Z') })
        .where(eq(venues.id, v3.venue.id));

      const page1 = await request(app.getHttpServer())
        .get('/admin/venues?sort=createdAt&desc=true&page=1&pageSize=2')
        .set('authorization', `Bearer ${admin.token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.total).toBe(3);
      expect(page1.body.pageSize).toBe(2);
      expect(page1.body.items.map((v: { name: string }) => v.name)).toEqual([
        'P3',
        'P2',
      ]);

      const page2 = await request(app.getHttpServer())
        .get('/admin/venues?sort=createdAt&desc=true&page=2&pageSize=2')
        .set('authorization', `Bearer ${admin.token}`);
      expect(page2.body.items.map((v: { name: string }) => v.name)).toEqual([
        'P1',
      ]);
    });

    it('list: rejects an invalid status filter (400)', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .get('/admin/venues?status=CLOSED')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(400);
    });

    it('metrics include reliabilityScore: weighted venue-cancellations over outcome reservations', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const venue = await seedVenue('ACTIVE');
      const offer = await seedPublishedOffer(venue.id);
      const today = belgradeToday();

      // 2 venue-cancellations: STAFF_ERROR (weight 3) + NO_SURPLUS_TODAY (weight 1).
      const cancelReasons = ['STAFF_ERROR', 'NO_SURPLUS_TODAY'] as const;
      // 8 outcome reservations (denominator): mix of COLLECTED/NO_SHOW/AUTO_CLOSED.
      const outcomeStatuses = [
        'COLLECTED',
        'COLLECTED',
        'COLLECTED',
        'NO_SHOW',
        'NO_SHOW',
        'NO_SHOW',
        'AUTO_CLOSED',
        'AUTO_CLOSED',
      ] as const;
      // Buyer-cancellations — must NOT dilute the reliabilityScore denominator.
      const buyerCancelStatuses = [
        'CANCELLED_ON_TIME',
        'CANCELLED_ON_TIME',
      ] as const;

      let code = 3000;
      for (const reason of cancelReasons) {
        const [r] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: String(code++).padStart(4, '0'),
            status: 'CANCELLED_BY_VENUE',
            cancellationReason: reason,
          })
          .returning();
        if (!r) throw new Error('reservation');
      }
      for (const status of outcomeStatuses) {
        const [r] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: String(code++).padStart(4, '0'),
            status,
          })
          .returning();
        if (!r) throw new Error('reservation');
      }
      for (const status of buyerCancelStatuses) {
        const [r] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.id,
            date: today,
            code: String(code++).padStart(4, '0'),
            status,
          })
          .returning();
        if (!r) throw new Error('reservation');
      }

      const res = await request(app.getHttpServer())
        .get(`/admin/venues/${venue.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      // (3*STAFF_ERROR + 1*NO_SURPLUS_TODAY) / 8 outcomes = 4/8 = 0.5.
      expect(res.body.metrics.reliabilityScore).toBeCloseTo(0.5, 5);
    });

    it('reliabilityScore is null for a venue with no outcome reservations', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const venue = await seedVenue('ACTIVE');
      const offer = await seedPublishedOffer(venue.id);
      const today = belgradeToday();

      // Only buyer-cancelled reservations — no COLLECTED/AUTO_CLOSED/NO_SHOW.
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId: buyer.id,
          date: today,
          code: '4000',
          status: 'CANCELLED_ON_TIME',
        })
        .returning();
      if (!r) throw new Error('reservation');

      const res = await request(app.getHttpServer())
        .get(`/admin/venues/${venue.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.metrics.reliabilityScore).toBeNull();
    });

    it('detail: a cancels-only venue reads reliabilityScore null with venueCancelCount > 0', async () => {
      // The red-flag consequence of this shape (score null + cancels > 0 must
      // still flag) now lives on /admin/metrics — see admin-metrics.e2e-spec.
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const cancelsOnly = await seedVenue('ACTIVE');
      const cancelsOnlyOffer = await seedPublishedOffer(cancelsOnly.id);
      const today = belgradeToday();

      let code = 6000;
      for (const reason of ['STAFF_ERROR', 'NO_SURPLUS_TODAY'] as const) {
        const [r] = await db
          .insert(reservations)
          .values({
            dailyOfferId: cancelsOnlyOffer.id,
            venueId: cancelsOnly.id,
            buyerId: buyer.id,
            date: today,
            code: String(code++).padStart(4, '0'),
            status: 'CANCELLED_BY_VENUE',
            cancellationReason: reason,
          })
          .returning();
        if (!r) throw new Error('reservation');
      }

      const detail = await request(app.getHttpServer())
        .get(`/admin/venues/${cancelsOnly.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(detail.status).toBe(200);
      expect(detail.body.metrics.reliabilityScore).toBeNull();
      expect(detail.body.metrics.venueCancelCount).toBe(2);
    });

    // ---- manual per-venue trial adjust + trial fields on the reads ----

    it('PATCH :id/trial sets trialEndsAt + VENUE_TRIAL_ADJUST audit {old, new}; null clears; detail reflects', async () => {
      const admin = await seedAdminToken();
      const venue = await seedVenue('ACTIVE');
      const until = new Date(Date.now() + 30 * 24 * 3600_000);

      const set = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/trial`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ trialEndsAt: until.toISOString() });
      expect(set.status).toBe(200);
      // The controller re-reads the admin detail — trialEndsAt rides it.
      expect(set.body.trialEndsAt).toBe(until.toISOString());

      const [afterSet] = await db
        .select({ trialEndsAt: venues.trialEndsAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(afterSet?.trialEndsAt?.getTime()).toBe(until.getTime());

      const clear = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/trial`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ trialEndsAt: null });
      expect(clear.status).toBe(200);
      expect(clear.body.trialEndsAt).toBeNull();
      const [afterClear] = await db
        .select({ trialEndsAt: venues.trialEndsAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(afterClear?.trialEndsAt).toBeNull();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, venue.id),
            eq(auditEvents.action, 'VENUE_TRIAL_ADJUST'),
          ),
        )
        .orderBy(auditEvents.createdAt);
      expect(audits).toHaveLength(2);
      expect(audits.every((a) => a.actorUserId === admin.id)).toBe(true);
      expect(audits[0]?.payload).toEqual({
        old: null,
        new: until.toISOString(),
      });
      expect(audits[1]?.payload).toEqual({
        old: until.toISOString(),
        new: null,
      });
    });

    it('trial PATCH → 404 on unknown venue; 400 on garbage date', async () => {
      const admin = await seedAdminToken();
      const missing = await request(app.getHttpServer())
        .patch('/admin/venues/00000000-0000-7000-8000-0000000000ff/trial')
        .set('authorization', `Bearer ${admin.token}`)
        .send({ trialEndsAt: null });
      expect(missing.status).toBe(404);

      const venue = await seedVenue('ACTIVE');
      const bad = await request(app.getHttpServer())
        .patch(`/admin/venues/${venue.id}/trial`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ trialEndsAt: 'sutra' });
      expect(bad.status).toBe(400);
    });

    it('list carries trialEndsAt per row (the „Probni period" column)', async () => {
      const admin = await seedAdminToken();
      const inTrial = await seedNamedVenue({
        venueName: 'Probni',
        chainName: 'LT',
      });
      const noTrial = await seedNamedVenue({
        venueName: 'Bez',
        chainName: 'LN',
      });
      const until = new Date(Date.now() + 10 * 24 * 3600_000);
      await db
        .update(venues)
        .set({ trialEndsAt: until })
        .where(eq(venues.id, inTrial.venue.id));

      const res = await request(app.getHttpServer())
        .get('/admin/venues')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      const items = res.body.items as Array<{
        id: string;
        trialEndsAt: string | null;
      }>;
      expect(items.find((v) => v.id === inTrial.venue.id)?.trialEndsAt).toBe(
        until.toISOString(),
      );
      expect(
        items.find((v) => v.id === noTrial.venue.id)?.trialEndsAt,
      ).toBeNull();
    });

    it('authz: BUYER → 403, CHAIN_OWNER → 403, no token → 401 on each route', async () => {
      const buyer = await seedBuyer();
      const chainOwner = await seedChainOwnerToken();
      const venue = await seedVenue('ACTIVE');
      const routes: Array<['get' | 'patch', string]> = [
        ['get', '/admin/venues'],
        ['get', `/admin/venues/${venue.id}`],
        ['patch', `/admin/venues/${venue.id}/suspend`],
        ['patch', `/admin/venues/${venue.id}/reactivate`],
        ['patch', `/admin/venues/${venue.id}/terminate`],
        ['patch', `/admin/venues/${venue.id}/trial`],
      ];
      for (const [method, path] of routes) {
        const buyerRes = await request(app.getHttpServer())
          [method](path)
          .set('authorization', `Bearer ${buyer.token}`)
          .send({});
        expect(buyerRes.status).toBe(403);

        const ownerRes = await request(app.getHttpServer())
          [method](path)
          .set('authorization', `Bearer ${chainOwner}`)
          .send({});
        expect(ownerRes.status).toBe(403);

        const anonRes = await request(app.getHttpServer())
          [method](path)
          .send({});
        expect(anonRes.status).toBe(401);
      }
    });
  },
);
