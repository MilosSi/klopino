import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  buyers,
  chains,
  dailyOffers,
  disputes,
  offerTemplateLines,
  offerTemplates,
  priorityTokens,
  pushEvents,
  pushTokens,
  reservations,
  users,
  venueFollows,
  venues,
} from '@so/db/schema';
import argon2 from 'argon2';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { AdminDisputeService } from './../src/admin/admin-dispute.service';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { OfferService } from './../src/offer/offer.service';
import { PriorityConsumeService } from './../src/offer/priority-consume.service';
import { MockPushProvider } from './../src/push/providers/mock-push.provider';
import { PUSH_PROVIDER } from './../src/push/push.types';
import { ReservationService } from './../src/reservation/reservation.service';
import { buyerValues } from './fixtures';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Priority tokens (e2e, DB) — O13',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    let reservationSvc: ReservationService;
    let consumer: PriorityConsumeService;
    let offerSvc: OfferService;
    let adminDisputes: AdminDisputeService;
    const provider = new MockPushProvider();

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PUSH_PROVIDER)
        .useValue(provider)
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
      reservationSvc = moduleRef.get(ReservationService);
      consumer = moduleRef.get(PriorityConsumeService);
      offerSvc = moduleRef.get(OfferService);
      adminDisputes = moduleRef.get(AdminDisputeService);
      app = moduleRef.createNestApplication<NestExpressApplication>({
        bufferLogs: true,
      });
      configureApp(app, validateEnv(process.env));
      await app.init();
    });
    afterAll(async () => app.close());
    beforeEach(async () => {
      provider.reset();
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
        'push_tokens',
        'venue_follows',
        'push_events',
        'ratings',
        'priority_tokens',
      ]);
    });

    let seq = 0;
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }
    async function seedBuyer(
      opts: { status?: 'ACTIVE' | 'BANNED'; deviceToken?: string } = {},
    ) {
      const [b] = await db
        .insert(buyers)
        .values({
          ...buyerValues({ phone: `+38162${String(seq++).padStart(7, '0')}` }),
          status: opts.status ?? 'ACTIVE',
          banExpiresAt:
            opts.status === 'BANNED' ? new Date(Date.now() + 86_400_000) : null,
        })
        .returning();
      if (!b) throw new Error('buyer');
      if (opts.deviceToken) {
        await db.insert(pushTokens).values({
          buyerId: b.id,
          token: opts.deviceToken,
          platform: 'android',
          locale: 'sr',
        });
      }
      return { row: b, token: tokens.signAccess({ sub: b.id, kind: 'BUYER' }) };
    }
    async function seedVenueOffer(
      opts: { startInMs?: number; endInMs?: number; remaining?: number } = {},
    ) {
      const pib = `88${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'C', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain');
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'Pekara Ogled',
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
          category: 'STANDARD',
          venueId: venue.id,
          date: belgradeToday(),
          bagCountTotal: 5,
          bagCountRemaining: opts.remaining ?? 3,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now + (opts.startInMs ?? 3600_000)),
          windowEndUtc: new Date(now + (opts.endInMs ?? 3 * 3600_000)),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return { venue, offer };
    }
    async function seedReserved(
      buyerId: string,
      opts: { startInMs?: number } = {},
    ) {
      const { venue, offer } = await seedVenueOffer(opts);
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: venue.id,
          buyerId,
          date: belgradeToday(),
          code: String(1000 + (seq++ % 9000)).padStart(4, '0'),
          status: 'RESERVED',
        })
        .returning();
      if (!r) throw new Error('reservation');
      return { venue, offer, reservation: r };
    }
    async function seedToken(
      buyerId: string,
      sourceReservationId: string,
      opts: { expiresInMs?: number; venueId?: string; armedAt?: Date } = {},
    ) {
      const [token] = await db
        .insert(priorityTokens)
        .values({
          buyerId,
          source: 'LATE_VENUE_CANCEL',
          sourceReservationId,
          expiresAt: new Date(
            Date.now() + (opts.expiresInMs ?? 30 * 86_400_000),
          ),
          targetVenueId: opts.venueId ?? null,
          armedAt: opts.venueId ? (opts.armedAt ?? new Date()) : null,
        })
        .returning();
      if (!token) throw new Error('token');
      return token;
    }
    const sentKinds = () => provider.sent.map((push) => push.data.kind);

    describe('earning', () => {
      it('LATE venue cancel (past the buyer cancel cutoff) mints ONE token; re-delivery mints none', async () => {
        const buyer = await seedBuyer({
          deviceToken: 'ExponentPushToken[pt1]',
        });
        // Window starts in 1h → the cutoff (start − 2h) is already behind us.
        const { reservation } = await seedReserved(buyer.row.id, {
          startInMs: 3600_000,
        });
        await reservationSvc.apply(reservation.id, {
          type: 'VENUE_CANCEL',
          reason: 'VENUE_CLOSED',
        });
        const minted = await db.select().from(priorityTokens);
        const token = minted[0];
        if (!token) throw new Error('no token minted');
        expect(minted.length).toBe(1);
        expect(token.source).toBe('LATE_VENUE_CANCEL');
        expect(token.buyerId).toBe(buyer.row.id);
        // ~30 days of validity.
        const ttlDays = (token.expiresAt.getTime() - Date.now()) / 86_400_000;
        expect(ttlDays).toBeGreaterThan(29.9);
        expect(ttlDays).toBeLessThanOrEqual(30);
        expect(sentKinds()).toContain('PRIORITY_EARNED');

        // Idempotent re-delivery (double tap / retried request).
        await reservationSvc.apply(reservation.id, {
          type: 'VENUE_CANCEL',
          reason: 'VENUE_CLOSED',
        });
        expect((await db.select().from(priorityTokens)).length).toBe(1);
      });

      it('EARLY venue cancel (buyer still had the exit) mints nothing', async () => {
        const buyer = await seedBuyer({
          deviceToken: 'ExponentPushToken[pt2]',
        });
        // Window starts in 5h → cutoff in 3h — the buyer could still cancel.
        const { reservation } = await seedReserved(buyer.row.id, {
          startInMs: 5 * 3600_000,
        });
        await reservationSvc.apply(reservation.id, {
          type: 'VENUE_CANCEL',
          reason: 'NO_SURPLUS_TODAY',
        });
        expect((await db.select().from(priorityTokens)).length).toBe(0);
        // The ordinary cancel push still went out.
        expect(sentKinds()).toContain('VENUE_CANCELLED');
        expect(sentKinds()).not.toContain('PRIORITY_EARNED');
      });

      it('a dispute resolved in the buyer favour mints a DISPUTE_WON token; venue-favour mints none', async () => {
        const buyer = await seedBuyer({
          deviceToken: 'ExponentPushToken[pt5]',
        });
        const { venue, reservation } = await seedReserved(buyer.row.id, {
          startInMs: -3 * 3600_000,
        });
        await db
          .update(reservations)
          .set({ status: 'NO_SHOW', noShowMarkedAt: new Date() })
          .where(eq(reservations.id, reservation.id));
        const [dispute] = await db
          .insert(disputes)
          .values({
            reservationId: reservation.id,
            status: 'OPEN',
            openedAt: new Date(),
          })
          .returning();
        if (!dispute) throw new Error('dispute');
        const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
        const [admin] = await db
          .insert(users)
          .values({
            chainId: null,
            email: `admin${seq++}@x.test`,
            passwordHash,
            name: 'A',
            role: 'ADMIN',
          })
          .returning();
        if (!admin) throw new Error('admin');

        await adminDisputes.resolveBuyer(admin.id, dispute.id, {});
        const minted = await db.select().from(priorityTokens);
        expect(minted.length).toBe(1);
        expect(minted[0]?.source).toBe('DISPUTE_WON');
        expect(minted[0]?.sourceReservationId).toBe(reservation.id);
        expect(sentKinds()).toContain('PRIORITY_EARNED');
        void venue;

        // Venue-favour resolution on another dispute mints nothing.
        const other = await seedBuyer({
          deviceToken: 'ExponentPushToken[pt6]',
        });
        const second = await seedReserved(other.row.id, {
          startInMs: -3 * 3600_000,
        });
        await db
          .update(reservations)
          .set({ status: 'NO_SHOW', noShowMarkedAt: new Date() })
          .where(eq(reservations.id, second.reservation.id));
        const [dispute2] = await db
          .insert(disputes)
          .values({
            reservationId: second.reservation.id,
            status: 'OPEN',
            openedAt: new Date(),
          })
          .returning();
        if (!dispute2) throw new Error('dispute2');
        await adminDisputes.resolveVenue(admin.id, dispute2.id, {});
        expect((await db.select().from(priorityTokens)).length).toBe(1);
      });
    });

    describe('GET/PUT/DELETE /me/priority-tokens', () => {
      it('lists live tokens with the armed target; hides expired and consumed', async () => {
        const buyer = await seedBuyer();
        const source = await seedReserved(buyer.row.id);
        const { venue } = await seedVenueOffer();
        const live = await seedToken(buyer.row.id, source.reservation.id, {
          venueId: venue.id,
        });
        const otherSource = await seedReserved(buyer.row.id);
        await seedToken(buyer.row.id, otherSource.reservation.id, {
          expiresInMs: -1000,
        });
        const res = await request(app.getHttpServer())
          .get('/me/priority-tokens')
          .set('authorization', `Bearer ${buyer.token}`);
        expect(res.status).toBe(200);
        expect(res.body.length).toBe(1);
        expect(res.body[0].id).toBe(live.id);
        expect(res.body[0].target).toEqual({
          venueId: venue.id,
          venueName: 'Pekara Ogled',
        });
      });

      it('arm → re-aim → disarm; 404 on a foreign token (IDOR); 409 on a dead one', async () => {
        const owner = await seedBuyer();
        const attacker = await seedBuyer();
        const source = await seedReserved(owner.row.id);
        const token = await seedToken(owner.row.id, source.reservation.id);
        const a = await seedVenueOffer();
        const b = await seedVenueOffer();

        const armed = await request(app.getHttpServer())
          .put(`/me/priority-tokens/${token.id}/target`)
          .set('authorization', `Bearer ${owner.token}`)
          .send({ venueId: a.venue.id });
        expect(armed.status).toBe(200);
        expect(armed.body[0].target.venueId).toBe(a.venue.id);

        const reAimed = await request(app.getHttpServer())
          .put(`/me/priority-tokens/${token.id}/target`)
          .set('authorization', `Bearer ${owner.token}`)
          .send({ venueId: b.venue.id });
        expect(reAimed.body[0].target.venueId).toBe(b.venue.id);

        const disarmed = await request(app.getHttpServer())
          .delete(`/me/priority-tokens/${token.id}/target`)
          .set('authorization', `Bearer ${owner.token}`);
        expect(disarmed.status).toBe(200);
        expect(disarmed.body[0].target).toBeNull();

        expect(
          (
            await request(app.getHttpServer())
              .put(`/me/priority-tokens/${token.id}/target`)
              .set('authorization', `Bearer ${attacker.token}`)
              .send({ venueId: a.venue.id })
          ).status,
        ).toBe(404);

        const deadSource = await seedReserved(owner.row.id);
        const dead = await seedToken(owner.row.id, deadSource.reservation.id, {
          expiresInMs: -1000,
        });
        const deadRes = await request(app.getHttpServer())
          .put(`/me/priority-tokens/${dead.id}/target`)
          .set('authorization', `Bearer ${owner.token}`)
          .send({ venueId: a.venue.id });
        expect(deadRes.status).toBe(409);
        expect(deadRes.body.code).toBe('PRIORITY_TOKEN_UNAVAILABLE');
      });
    });

    describe('consume at publish', () => {
      it('armed tokens reserve FIFO by aim time through the normal create flow', async () => {
        const first = await seedBuyer({
          deviceToken: 'ExponentPushToken[pt3]',
        });
        const second = await seedBuyer({
          deviceToken: 'ExponentPushToken[pt4]',
        });
        const { venue, offer } = await seedVenueOffer({ remaining: 1 });
        const s1 = await seedReserved(first.row.id);
        const s2 = await seedReserved(second.row.id);
        // second AIMED EARLIER → second wins the single bag.
        await seedToken(second.row.id, s2.reservation.id, {
          venueId: venue.id,
          armedAt: new Date(Date.now() - 3600_000),
        });
        const laterToken = await seedToken(first.row.id, s1.reservation.id, {
          venueId: venue.id,
          armedAt: new Date(),
        });

        const { reserved } = await consumer.consumeForPublish(
          venue.id,
          offer.id,
        );
        expect(reserved).toBe(1);

        const made = await db
          .select()
          .from(reservations)
          .where(
            and(
              eq(reservations.dailyOfferId, offer.id),
              eq(reservations.buyerId, second.row.id),
            ),
          );
        expect(made.length).toBe(1);
        expect(sentKinds()).toContain('PRIORITY_RESERVED');
        // Inventory went through the atomic decrement.
        const [offerRow] = await db
          .select({ remaining: dailyOffers.bagCountRemaining })
          .from(dailyOffers)
          .where(eq(dailyOffers.id, offer.id));
        expect(offerRow?.remaining).toBe(0);
        // The loser stays armed for the next publish.
        const [survivor] = await db
          .select()
          .from(priorityTokens)
          .where(eq(priorityTokens.id, laterToken.id));
        expect(survivor?.consumedReservationId).toBeNull();
        expect(survivor?.targetVenueId).toBe(venue.id);
      });

      it('a banned buyer token does not fire but survives; an expired one never fires', async () => {
        const banned = await seedBuyer({ status: 'BANNED' });
        const fine = await seedBuyer();
        const { venue, offer } = await seedVenueOffer({ remaining: 3 });
        const sBanned = await seedReserved(banned.row.id);
        const sExpired = await seedReserved(fine.row.id);
        const bannedToken = await seedToken(
          banned.row.id,
          sBanned.reservation.id,
          {
            venueId: venue.id,
          },
        );
        await seedToken(fine.row.id, sExpired.reservation.id, {
          venueId: venue.id,
          expiresInMs: -1000,
        });

        const { reserved } = await consumer.consumeForPublish(
          venue.id,
          offer.id,
        );
        expect(reserved).toBe(0);
        expect(
          (
            await db
              .select()
              .from(reservations)
              .where(eq(reservations.dailyOfferId, offer.id))
          ).length,
        ).toBe(0);
        const [survivor] = await db
          .select()
          .from(priorityTokens)
          .where(eq(priorityTokens.id, bannedToken.id));
        expect(survivor?.consumedReservationId).toBeNull();
        expect(survivor?.targetVenueId).toBe(venue.id);
      });

      it('O11 (2 per venue/day already) leaves the token armed', async () => {
        const buyer = await seedBuyer();
        const { venue, offer } = await seedVenueOffer({ remaining: 5 });
        // Two live same-venue same-day reservations already.
        for (const code of ['7001', '7002']) {
          await db.insert(reservations).values({
            dailyOfferId: offer.id,
            venueId: venue.id,
            buyerId: buyer.row.id,
            date: belgradeToday(),
            code,
            status: 'RESERVED',
          });
        }
        const source = await seedReserved(buyer.row.id);
        const token = await seedToken(buyer.row.id, source.reservation.id, {
          venueId: venue.id,
        });
        const { reserved } = await consumer.consumeForPublish(
          venue.id,
          offer.id,
        );
        expect(reserved).toBe(0);
        const [survivor] = await db
          .select()
          .from(priorityTokens)
          .where(eq(priorityTokens.id, token.id));
        expect(survivor?.consumedReservationId).toBeNull();
      });
    });

    describe('split publish across categories', () => {
      /** A venue whose effective template sells STANDARD 400 + GURMAN 800. */
      async function seedVenueWithTemplate() {
        const pib = `86${String(seq++).padStart(6, '0')}`;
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
            email: `pt${seq++}@x.test`,
            passwordHash,
            name: 'O',
            role: 'CHAIN_OWNER',
          })
          .returning();
        const [venue] = await db
          .insert(venues)
          .values({
            chainId: chain.id,
            name: 'Pekara Ogled',
            type: 'BAKERY',
            address: 'A',
            lat: 44,
            lng: 20,
            pib,
            status: 'ACTIVE',
          })
          .returning();
        if (!owner || !venue) throw new Error('venue');
        const [tpl] = await db
          .insert(offerTemplates)
          .values({
            venueId: venue.id,
            daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
            windowStartLocal: '00:05',
            windowEndLocal: '23:59',
          })
          .returning();
        if (!tpl) throw new Error('template');
        await db.insert(offerTemplateLines).values([
          { templateId: tpl.id, category: 'STANDARD', bagCount: 3, price: 400 },
          { templateId: tpl.id, category: 'GURMAN', bagCount: 1, price: 800 },
        ]);
        return { chain, owner, venue };
      }

      it('a SECOND publish aims the token at the cheapest LIVE bag of the day, and followers are not re-notified', async () => {
        const follower = await seedBuyer({
          deviceToken: 'ExponentPushToken[sp1]',
        });
        const holder = await seedBuyer({
          deviceToken: 'ExponentPushToken[sp2]',
        });
        const { owner, venue } = await seedVenueWithTemplate();
        await db
          .insert(venueFollows)
          .values({ buyerId: follower.row.id, venueId: venue.id });

        // 1) The venue opens the day with STANDARD only (GURMAN count 0).
        const first = await offerSvc.publishTodayForVenue(venue.id, owner.id, {
          counts: [
            { category: 'STANDARD', bagCountTotal: 3 },
            { category: 'GURMAN', bagCountTotal: 0 },
          ],
        });
        expect(first).toHaveLength(1);
        const standard = first[0];
        if (!standard) throw new Error('standard offer');
        expect(standard.category).toBe('STANDARD');
        // Followers heard ONCE, at the entry price.
        const published = () =>
          provider.sent.filter((push) => push.data.kind === 'OFFER_PUBLISHED');
        expect(published()).toHaveLength(1);
        expect(published()[0]?.body).toContain('400');

        // 2) A token is aimed at the venue, then the venue publishes the rest
        //    of the template — GURMAN alone lands in THIS batch.
        const source = await seedReserved(holder.row.id);
        const token = await seedToken(holder.row.id, source.reservation.id, {
          venueId: venue.id,
        });
        const second = await offerSvc.publishTodayForVenue(
          venue.id,
          owner.id,
          {},
        );
        expect(second).toHaveLength(1);
        expect(second[0]?.category).toBe('GURMAN');

        // The token took the 400 RSD STANDARD bag that was already live —
        // never the pricier Gurman the buyer never consented to.
        const made = await db
          .select()
          .from(reservations)
          .where(eq(reservations.venueId, venue.id));
        expect(made).toHaveLength(1);
        expect(made[0]?.dailyOfferId).toBe(standard.id);
        const [consumed] = await db
          .select()
          .from(priorityTokens)
          .where(eq(priorityTokens.id, token.id));
        expect(consumed?.consumedReservationId).toBe(made[0]?.id);

        // No SECOND fan-out: the day was already open, so followers hear
        // nothing new (and never a "kese od 800 RSD" push).
        expect(published()).toHaveLength(1);
        const ledger = await db
          .select()
          .from(pushEvents)
          .where(
            and(
              eq(pushEvents.buyerId, follower.row.id),
              eq(pushEvents.kind, 'OFFER_PUBLISHED'),
            ),
          );
        expect(ledger).toHaveLength(1);
      });

      it('a single multi-category publish is unchanged: ONE push and the token takes the cheapest line', async () => {
        const follower = await seedBuyer({
          deviceToken: 'ExponentPushToken[sp3]',
        });
        const holder = await seedBuyer({
          deviceToken: 'ExponentPushToken[sp4]',
        });
        const { owner, venue } = await seedVenueWithTemplate();
        await db
          .insert(venueFollows)
          .values({ buyerId: follower.row.id, venueId: venue.id });
        const source = await seedReserved(holder.row.id);
        await seedToken(holder.row.id, source.reservation.id, {
          venueId: venue.id,
        });

        const offers = await offerSvc.publishTodayForVenue(
          venue.id,
          owner.id,
          {},
        );
        expect(offers).toHaveLength(2);
        const standard = offers.find((offer) => offer.category === 'STANDARD');
        const published = provider.sent.filter(
          (push) => push.data.kind === 'OFFER_PUBLISHED',
        );
        expect(published).toHaveLength(1);
        expect(published[0]?.body).toContain('400');

        const made = await db
          .select()
          .from(reservations)
          .where(eq(reservations.venueId, venue.id));
        expect(made).toHaveLength(1);
        expect(made[0]?.dailyOfferId).toBe(standard?.id);
      });
    });
  },
);
