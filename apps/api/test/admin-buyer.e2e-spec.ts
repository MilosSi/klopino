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
  priorityTokens,
  ratings,
  reservationEvents,
  reservations,
  strikes,
  userVenues,
  users,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { and, count, eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { activeStrikesWhere } from './../src/common/active-strikes';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import {
  EMAIL_PROVIDER,
  type EmailMessage,
} from './../src/infra/email/email.types';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Admin buyer: ban/unban/detail (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    const sentMails: EmailMessage[] = [];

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
        .overrideProvider(EMAIL_PROVIDER)
        .useValue({
          send: async (msg: EmailMessage) => {
            sentMails.push(msg);
          },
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
      sentMails.length = 0;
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
        'ratings',
        'priority_tokens',
        'push_tokens',
        'venue_follows',
        'push_events',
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
    /** A venue-scoped staff user (OWNER or STAFF) with a live assignment. */
    async function seedVenueRoleToken(role: 'VENUE_OWNER' | 'VENUE_STAFF') {
      const pib = `87${String(seq++).padStart(6, '0')}`;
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
          status: 'ACTIVE',
        })
        .returning();
      if (!venue) throw new Error('venue');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [u] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `v${seq}@x.test`,
          passwordHash,
          name: 'V',
          role,
        })
        .returning();
      if (!u) throw new Error('user');
      await db.insert(userVenues).values({ userId: u.id, venueId: venue.id });
      return tokens.signAccess({ sub: u.id, kind: 'USER' });
    }
    async function seedBuyer(phone?: string) {
      const [b] = await db
        .insert(buyers)
        .values(
          buyerValues({
            phone: phone ?? `+38160${String(seq++).padStart(7, '0')}`,
          }),
        )
        .returning();
      if (!b) throw new Error('buyer');
      return {
        id: b.id,
        phone: b.phone,
        email: b.email,
        token: tokens.signAccess({ sub: b.id, kind: 'BUYER' }),
      };
    }
    async function seedPublishedOffer(
      venueStatus: 'ACTIVE' | 'ONBOARDING' = 'ACTIVE',
      venueName = 'V',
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
          name: venueName,
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib,
          status: venueStatus,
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
          bagCountRemaining: 5,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now + 3_600_000),
          windowEndUtc: new Date(now + 2 * 3_600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      return offer;
    }

    // ——— A. GET /admin/buyers — browsable list ————————————————

    it('search by email fragment → envelope with the matching buyer, masked phone, table columns', async () => {
      const admin = await seedAdminToken();
      const [hit] = await db
        .insert(buyers)
        .values(
          buyerValues({
            email: 'trazeni.kupac@test.local',
            phone: '+381601111222',
          }),
        )
        .returning();
      if (!hit) throw new Error('buyer');
      await seedBuyer(); // noise — must not match

      const res = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ q: 'trazeni.kupac' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(12);
      expect(res.body.items.length).toBe(1);
      expect(res.body.items[0].id).toBe(hit.id);
      expect(res.body.items[0].email).toBe('trazeni.kupac@test.local');
      expect(res.body.items[0].status).toBe('ACTIVE');
      expect(res.body.items[0].effectiveStatus).toBe('ACTIVE');
      expect(res.body.items[0].memberSince).toBeTruthy();
      expect(res.body.items[0].phoneMasked).toContain('•');
      // Table columns (4b): the denormalized counter + live strike count.
      expect(res.body.items[0].savedMealsCount).toBe(0);
      expect(res.body.items[0].activeStrikes).toBe(0);
      // statusCounts honour q (1 match), never the whole base (2 buyers).
      expect(res.body.statusCounts).toEqual({ ACTIVE: 1, BANNED: 0 });
      // The raw phone must never appear anywhere in the response body.
      expect(JSON.stringify(res.body)).not.toContain('+381601111222');
    });

    it('browse-all: empty q lists the whole base newest-first with statusCounts; browse access is logged', async () => {
      const admin = await seedAdminToken();
      const older = await seedBuyer();
      const newer = await seedBuyer();
      const infoSpy = vi.spyOn(PinoLogger.prototype, 'info');

      const res = await request(app.getHttpServer())
        .get('/admin/buyers')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      expect(res.body.items.length).toBe(2);
      // Default sort: memberSince desc (newest first), id tiebreak.
      expect(res.body.items[0].id).toBe(newer.id);
      expect(res.body.items[1].id).toBe(older.id);
      expect(res.body.statusCounts).toEqual({ ACTIVE: 2, BANNED: 0 });

      // Sensitive-data access trail: the browse-all read names the actor.
      expect(infoSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          op: 'buyerListBrowse',
          actorUserId: admin.id,
        }),
        expect.any(String),
      );
      infoSpy.mockRestore();
    });

    it('q matches the buyer name too (ilike, wildcard-escaped)', async () => {
      const admin = await seedAdminToken();
      const [hit] = await db
        .insert(buyers)
        .values(buyerValues({ name: 'Milena Milenković' }))
        .returning();
      if (!hit) throw new Error('buyer');
      await seedBuyer(); // noise

      const res = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ q: 'milenkov' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0].id).toBe(hit.id);
    });

    it('status filter uses EFFECTIVE semantics and agrees with domain isBuyerBanned on the expired-ban row', async () => {
      const admin = await seedAdminToken();
      const active = await seedBuyer();
      const [live] = await db
        .insert(buyers)
        .values(
          buyerValues({
            status: 'BANNED',
            banExpiresAt: new Date(Date.now() + 86_400_000),
          }),
        )
        .returning();
      const [permanent] = await db
        .insert(buyers)
        .values(buyerValues({ status: 'BANNED', banExpiresAt: null }))
        .returning();
      // The tricky row: raw status BANNED but the timed ban has EXPIRED —
      // domain isBuyerBanned() says ACTIVE; the SQL predicate must agree.
      const [expired] = await db
        .insert(buyers)
        .values(
          buyerValues({
            status: 'BANNED',
            banExpiresAt: new Date(Date.now() - 86_400_000),
          }),
        )
        .returning();
      if (!live || !permanent || !expired) throw new Error('buyers');

      const banned = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ status: 'BANNED' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(banned.status).toBe(200);
      expect(banned.body.total).toBe(2);
      const bannedIds = banned.body.items.map((i: { id: string }) => i.id);
      expect(bannedIds).toContain(live.id);
      expect(bannedIds).toContain(permanent.id);
      expect(bannedIds).not.toContain(expired.id);

      const activeRes = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ status: 'ACTIVE' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(activeRes.status).toBe(200);
      expect(activeRes.body.total).toBe(2);
      const activeIds = activeRes.body.items.map((i: { id: string }) => i.id);
      expect(activeIds).toContain(active.id);
      expect(activeIds).toContain(expired.id);
      // Per-row mapping stays the domain fn: the expired-ban row reads ACTIVE.
      const expiredItem = activeRes.body.items.find(
        (i: { id: string }) => i.id === expired.id,
      );
      expect(expiredItem.status).toBe('BANNED');
      expect(expiredItem.effectiveStatus).toBe('ACTIVE');

      // statusCounts ignore the status filter (pills show the whole picture)
      // but both filtered totals reconcile with them.
      expect(banned.body.statusCounts).toEqual({ ACTIVE: 2, BANNED: 2 });
      expect(activeRes.body.statusCounts).toEqual({ ACTIVE: 2, BANNED: 2 });
    });

    it('sort: savedMeals and name are SQL-sorted with desc; pages are stable', async () => {
      const admin = await seedAdminToken();
      const [a] = await db
        .insert(buyers)
        .values(buyerValues({ name: 'Ana', savedMealsCount: 5 }))
        .returning();
      const [b] = await db
        .insert(buyers)
        .values(buyerValues({ name: 'Vera', savedMealsCount: 9 }))
        .returning();
      const [c] = await db
        .insert(buyers)
        .values(buyerValues({ name: 'Mina', savedMealsCount: 1 }))
        .returning();
      if (!a || !b || !c) throw new Error('buyers');

      const byMeals = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ sort: 'savedMeals', desc: 'true' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(byMeals.status).toBe(200);
      expect(byMeals.body.items.map((i: { id: string }) => i.id)).toEqual([
        b.id,
        a.id,
        c.id,
      ]);

      const byName = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ sort: 'name', desc: 'false' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(byName.body.items.map((i: { id: string }) => i.id)).toEqual([
        a.id,
        c.id,
        b.id,
      ]);
    });

    it('list activeStrikes counts only live strikes (not expired, not soft-deleted) in one pass', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const other = await seedBuyer();
      const offer = await seedPublishedOffer();
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date: belgradeToday(),
          code: '6001',
          status: 'NO_SHOW',
        })
        .returning();
      if (!r) throw new Error('reservation');
      await db.insert(strikes).values([
        {
          buyerId: buyer.id,
          reservationId: r.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(Date.now() + 90 * 86_400_000),
        },
        {
          buyerId: buyer.id,
          reservationId: r.id,
          reason: 'LATE_CANCEL',
          expiresAt: new Date(Date.now() - 86_400_000),
        },
        {
          buyerId: buyer.id,
          reservationId: r.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(Date.now() + 90 * 86_400_000),
          deletedAt: new Date(),
        },
      ]);

      const res = await request(app.getHttpServer())
        .get('/admin/buyers')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      const withStrikes = res.body.items.find(
        (i: { id: string }) => i.id === buyer.id,
      );
      const clean = res.body.items.find(
        (i: { id: string }) => i.id === other.id,
      );
      expect(withStrikes.activeStrikes).toBe(1);
      expect(clean.activeStrikes).toBe(0);
    });

    it('a strike that expires exactly now no longer counts (activeStrikesWhere boundary)', async () => {
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer();
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date: belgradeToday(),
          code: '6002',
          status: 'NO_SHOW',
        })
        .returning();
      if (!r) throw new Error('reservation');
      const now = new Date('2026-06-15T12:00:00Z');
      await db.insert(strikes).values([
        {
          buyerId: buyer.id,
          reservationId: r.id,
          reason: 'NO_SHOW',
          expiresAt: now,
        },
        {
          buyerId: buyer.id,
          reservationId: r.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(now.getTime() + 1),
        },
      ]);

      const [counted] = await db
        .select({ value: count() })
        .from(strikes)
        .where(and(eq(strikes.buyerId, buyer.id), activeStrikesWhere(now)));
      expect(counted?.value).toBe(1);
    });

    it('search item effectiveStatus applies the read-side ban rule (expired timed ban → ACTIVE)', async () => {
      const admin = await seedAdminToken();
      await db.insert(buyers).values(
        buyerValues({
          email: 'istekla.pauza@test.local',
          phone: '+381601111333',
          status: 'BANNED',
          banExpiresAt: new Date(Date.now() - 24 * 3600_000),
        }),
      );

      const res = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ q: 'istekla.pauza' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.items[0].status).toBe('BANNED');
      expect(res.body.items[0].effectiveStatus).toBe('ACTIVE');
    });

    it('search by phone: international, spaced local „060 111-2333" and bare local formats all hit', async () => {
      const admin = await seedAdminToken();
      const [hit] = await db
        .insert(buyers)
        .values(buyerValues({ phone: '+381601112333' }))
        .returning();
      if (!hit) throw new Error('buyer');

      for (const q of ['+381601112333', '060 111-2333', '0601112333']) {
        const res = await request(app.getHttpServer())
          .get('/admin/buyers')
          .query({ q })
          .set('authorization', `Bearer ${admin.token}`);
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        expect(res.body.items[0].id).toBe(hit.id);
      }
    });

    it('soft-deleted buyers never surface — not in a q search, not in browse-all', async () => {
      const admin = await seedAdminToken();
      await db
        .insert(buyers)
        .values(
          buyerValues({
            email: 'obrisani@test.local',
            deletedAt: new Date(),
          }),
        )
        .returning();
      const res = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ q: 'obrisani' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(0);
      expect(res.body.items).toEqual([]);

      const browse = await request(app.getHttpServer())
        .get('/admin/buyers')
        .set('authorization', `Bearer ${admin.token}`);
      expect(browse.status).toBe(200);
      expect(browse.body.total).toBe(0);
      expect(browse.body.items).toEqual([]);
      expect(browse.body.statusCounts).toEqual({ ACTIVE: 0, BANNED: 0 });
    });

    it('search escapes LIKE wildcards: q="%%%" matches nothing; q="a_a" hits only a literal a_a', async () => {
      const admin = await seedAdminToken();
      // Unescaped, '%a_a%' would match the "ana" in banana@… (`_` = any char)
      // and '%%%' would match every buyer. Escaped, only the literal wins.
      await db
        .insert(buyers)
        .values([
          buyerValues({ email: 'banana@test.local' }),
          buyerValues({ email: 'pekara_a@test.local' }),
        ]);

      const wildcards = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ q: '%%%' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(wildcards.status).toBe(200);
      expect(wildcards.body.total).toBe(0);
      expect(wildcards.body.items).toEqual([]);

      const underscore = await request(app.getHttpServer())
        .get('/admin/buyers')
        .query({ q: 'a_a' })
        .set('authorization', `Bearer ${admin.token}`);
      expect(underscore.status).toBe(200);
      expect(underscore.body.total).toBe(1);
      expect(underscore.body.items[0].email).toBe('pekara_a@test.local');
    });

    it('ban without days → PERMANENT: status BANNED, banExpiresAt null, audit BUYER_BAN; banned buyer cannot RESERVE', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer();

      const banRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Test ban reason.' });
      expect(banRes.status).toBe(201);
      expect(banRes.body.status).toBe('BANNED');
      expect(banRes.body.phoneMasked).not.toBe(buyer.phone);
      expect(banRes.body.phoneMasked).toContain('•');

      // No `days` → permanent ban: nothing to auto-lift.
      expect(banRes.body.banExpiresAt).toBeNull();

      // Audit row present, recording the ban as permanent (days: null).
      const [row] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, buyer.id));
      expect(row?.action).toBe('BUYER_BAN');
      expect(row?.actorUserId).toBe(admin.id);
      expect(row?.payload).toMatchObject({ days: null });

      // Banned buyer cannot RESERVE.
      const reserveRes = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(reserveRes.status).toBe(403);
      expect(reserveRes.body.code).toBe('RESERVATION_BUYER_BANNED');
    });

    it('ban with days: 7 → banExpiresAt ~now+7d', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();

      const banRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Short ban.', days: 7 });
      expect(banRes.status).toBe(201);
      expect(banRes.body.status).toBe('BANNED');

      const banExpiresAt = new Date(banRes.body.banExpiresAt as string);
      const nowMs = Date.now();
      const sevenDaysMs = 7 * 86_400_000;
      expect(banExpiresAt.getTime()).toBeGreaterThan(
        nowMs + sevenDaysMs - 60_000,
      );
      expect(banExpiresAt.getTime()).toBeLessThan(nowMs + sevenDaysMs + 60_000);
    });

    it('unban → status ACTIVE, banExpiresAt null, audit BUYER_UNBAN; buyer can reserve again', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer('ACTIVE');

      // First ban.
      const banRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Temporary.' });
      expect(banRes.status).toBe(201);
      expect(banRes.body.status).toBe('BANNED');

      // Verify reserved is blocked.
      const blockedRes = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(blockedRes.status).toBe(403);

      // Unban.
      const unbanRes = await request(app.getHttpServer())
        .delete(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(unbanRes.status).toBe(200);
      expect(unbanRes.body.status).toBe('ACTIVE');
      expect(unbanRes.body.banExpiresAt).toBeNull();

      // Audit rows: BUYER_BAN + BUYER_UNBAN.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, buyer.id));
      expect(audits.length).toBe(2);
      const actions = audits.map((a) => a.action);
      expect(actions).toContain('BUYER_BAN');
      expect(actions).toContain('BUYER_UNBAN');

      // After unban, buyer can reserve again.
      const reserveRes = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(reserveRes.status).toBe(201);
      expect(reserveRes.body.status).toBe('RESERVED');
    });

    it('detail → phoneMasked (not raw phone), activeStrikes correct, recentOutcomes present', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer('+381601234567');
      const offer = await seedPublishedOffer();

      // Seed one live strike.
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date: belgradeToday(),
          code: '9999',
          status: 'NO_SHOW',
        })
        .returning();
      if (!r) throw new Error('reservation');
      await db.insert(strikes).values({
        buyerId: buyer.id,
        reservationId: r.id,
        reason: 'NO_SHOW',
        expiresAt: new Date(Date.now() + 90 * 86_400_000),
      });

      const res = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(buyer.id);
      // Phone is masked — must differ from raw phone and contain the mask character.
      expect(res.body.phoneMasked).not.toBe(buyer.phone);
      expect(res.body.phoneMasked).toContain('•');
      expect(res.body.activeStrikes).toBe(1);
      expect(Array.isArray(res.body.recentOutcomes)).toBe(true);
      expect(res.body.recentOutcomes.length).toBe(1);
      expect(res.body.recentOutcomes[0].reservationId).toBe(r.id);
      expect(res.body.recentOutcomes[0].status).toBe('NO_SHOW');
    });

    // ——— B. Detail v2 ————————————————————————————————————————————————————

    it('detail v2: identity block, active strikes, activeReservations join, lastRatings countsNow, live priorityTokens, banThreshold', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer();

      const seedReservation = async (
        status: 'RESERVED' | 'COLLECTED' | 'NO_SHOW',
        code: string,
      ) => {
        const [r] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId: offer.venueId,
            buyerId: buyer.id,
            date: belgradeToday(),
            code,
            status,
          })
          .returning();
        if (!r) throw new Error('reservation');
        return r;
      };
      const reserved = await seedReservation('RESERVED', '1111');
      const collected = await seedReservation('COLLECTED', '2222');
      const noShow = await seedReservation('NO_SHOW', '3333');

      // Strikes: one active, one expired, one soft-deleted — only the active
      // one may surface in the v2 strikes block.
      await db.insert(strikes).values([
        {
          buyerId: buyer.id,
          reservationId: noShow.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(Date.now() + 90 * 86_400_000),
        },
        {
          buyerId: buyer.id,
          reservationId: collected.id,
          reason: 'LATE_CANCEL',
          expiresAt: new Date(Date.now() - 86_400_000),
        },
        {
          buyerId: buyer.id,
          reservationId: reserved.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(Date.now() + 90 * 86_400_000),
          deletedAt: new Date(),
        },
      ]);

      // Ratings: on a COLLECTED reservation (counts) and a NO_SHOW one (does not).
      await db.insert(ratings).values([
        {
          reservationId: collected.id,
          buyerId: buyer.id,
          venueId: offer.venueId,
          stars: 5,
        },
        {
          reservationId: noShow.id,
          buyerId: buyer.id,
          venueId: offer.venueId,
          stars: 2,
        },
      ]);

      // A live (unexpired, unconsumed) priority token.
      await db.insert(priorityTokens).values({
        buyerId: buyer.id,
        source: 'DISPUTE_WON',
        sourceReservationId: noShow.id,
        expiresAt: new Date(Date.now() + 14 * 86_400_000),
      });

      const res = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);

      // Identity block.
      expect(res.body.name).toBeTruthy();
      expect(res.body.email).toContain('@');
      expect(res.body.emailVerified).toBe(true);
      expect(res.body.memberSince).toBeTruthy();
      expect(res.body.savedMealsCount).toBe(0);
      expect(res.body.effectiveStatus).toBe('ACTIVE');
      expect(res.body.banContext).toBeNull();
      expect(res.body.banThreshold).toBe(2);

      // Strikes: only the live, unexpired one.
      expect(res.body.strikes.length).toBe(1);
      expect(res.body.strikes[0].reason).toBe('NO_SHOW');
      expect(res.body.strikes[0].expiresAt).toBeTruthy();
      expect(res.body.activeStrikes).toBe(1);

      // Active reservations: the RESERVED one only, with the venue join.
      expect(res.body.activeReservations.length).toBe(1);
      expect(res.body.activeReservations[0].id).toBe(reserved.id);
      expect(res.body.activeReservations[0].code).toBe('1111');
      expect(res.body.activeReservations[0].venueName).toBe('V');
      expect(res.body.activeReservations[0].venueAddress).toBe('A');
      expect(res.body.activeReservations[0].price).toBe(400);
      expect(res.body.activeReservations[0].windowStartUtc).toBeTruthy();
      expect(res.body.activeReservations[0].windowEndUtc).toBeTruthy();

      // Ratings: COLLECTED counts now, NO_SHOW does not (O14 read-side).
      expect(res.body.lastRatings.length).toBe(2);
      const fiveStar = res.body.lastRatings.find(
        (r: { stars: number }) => r.stars === 5,
      );
      const twoStar = res.body.lastRatings.find(
        (r: { stars: number }) => r.stars === 2,
      );
      expect(fiveStar.countsNow).toBe(true);
      expect(fiveStar.venueName).toBe('V');
      expect(twoStar.countsNow).toBe(false);

      // Live token, buyer-app shape.
      expect(res.body.priorityTokens.length).toBe(1);
      expect(res.body.priorityTokens[0].source).toBe('DISPUTE_WON');
      expect(res.body.priorityTokens[0].target).toBeNull();
    });

    it('detail v2: expired timed ban → effectiveStatus ACTIVE (read-side rule) while raw status stays BANNED', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      await db
        .update(buyers)
        .set({
          status: 'BANNED',
          banExpiresAt: new Date(Date.now() - 3_600_000),
        })
        .where(eq(buyers.id, buyer.id));

      const res = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('BANNED');
      expect(res.body.effectiveStatus).toBe('ACTIVE');
      // Not effectively banned → no ban context.
      expect(res.body.banContext).toBeNull();
    });

    it('detail v2: banContext after an admin ban carries reason + byName + at', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();

      const banRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Zloupotreba rezervacija.', days: 30 });
      expect(banRes.status).toBe(201);

      const res = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.effectiveStatus).toBe('BANNED');
      expect(res.body.banContext).toMatchObject({
        reason: 'Zloupotreba rezervacija.',
        byName: 'A',
      });
      expect(res.body.banContext.at).toBeTruthy();
    });

    // ——— Detail — „Navike" (stats, topVenues, recentOutcomes) ——————

    it('detail v3: stats buckets every reservation status; topVenues top-collected-first; recentOutcomes carry venue + code; access is logged', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const offer1 = await seedPublishedOffer('ACTIVE', 'Pekara Kod Mike');
      const offer2 = await seedPublishedOffer('ACTIVE', 'Riblja pijaca');

      const seedRes = async (
        offer: typeof offer1,
        status:
          | 'RESERVED'
          | 'CANCELLED_ON_TIME'
          | 'CANCELLED_LATE'
          | 'CANCELLED_BY_VENUE'
          | 'COLLECTED'
          | 'AUTO_CLOSED'
          | 'NO_SHOW',
        date: string,
        code: string,
      ) => {
        await db.insert(reservations).values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date,
          code,
          status,
        });
      };
      // Venue 1: one of EVERY status — the exhaustive-bucketing fixture.
      await seedRes(offer1, 'RESERVED', '2026-07-15', '5001');
      await seedRes(offer1, 'CANCELLED_ON_TIME', '2026-07-01', '5002');
      await seedRes(offer1, 'CANCELLED_LATE', '2026-07-02', '5003');
      await seedRes(offer1, 'CANCELLED_BY_VENUE', '2026-07-03', '5004');
      await seedRes(offer1, 'COLLECTED', '2026-07-02', '5005');
      await seedRes(offer1, 'AUTO_CLOSED', '2026-07-03', '5006');
      await seedRes(offer1, 'NO_SHOW', '2026-07-20', '4242');
      // Venue 2: three collected outcomes — must rank first in topVenues.
      await seedRes(offer2, 'COLLECTED', '2026-07-05', '5007');
      await seedRes(offer2, 'COLLECTED', '2026-07-10', '5008');
      await seedRes(offer2, 'AUTO_CLOSED', '2026-07-08', '5009');

      const infoSpy = vi.spyOn(PinoLogger.prototype, 'info');
      const res = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);

      // Stats: every status lands in exactly one bucket; the RESERVED row is
      // „active" — counted in the total, absent from the other buckets.
      expect(res.body.stats).toEqual({
        totalReservations: 10,
        collected: 5,
        noShows: 1,
        cancels: 3,
      });

      // topVenues: collected outcomes only (COLLECTED + AUTO_CLOSED), most
      // collected first, with the NEWEST collected date per venue.
      expect(res.body.topVenues).toEqual([
        {
          venueName: 'Riblja pijaca',
          collectedCount: 3,
          lastCollectedAt: '2026-07-10',
        },
        {
          venueName: 'Pekara Kod Mike',
          collectedCount: 2,
          lastCollectedAt: '2026-07-03',
        },
      ]);

      // recentOutcomes: newest-first with the venue + code („gde i kada").
      expect(res.body.recentOutcomes.length).toBe(10);
      expect(res.body.recentOutcomes[0]).toMatchObject({
        status: 'NO_SHOW',
        date: '2026-07-20',
        venueName: 'Pekara Kod Mike',
        code: '4242',
      });

      // Sensitive-data access trail: every profile view names the actor.
      expect(infoSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          op: 'buyerDetailView',
          buyerId: buyer.id,
          actorUserId: admin.id,
        }),
        expect.any(String),
      );
      infoSpy.mockRestore();
    });

    it('detail v3: a buyer with no reservations gets zeroed stats and empty lists', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();

      const res = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.stats).toEqual({
        totalReservations: 0,
        collected: 0,
        noShows: 0,
        cancels: 0,
      });
      expect(res.body.topVenues).toEqual([]);
      expect(res.body.recentOutcomes).toEqual([]);
    });

    // ——— C. DELETE /admin/buyers/:id/strikes/:strikeId ————————————————————

    async function seedStrike(buyerId: string) {
      const offer = await seedPublishedOffer();
      const [r] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId,
          date: belgradeToday(),
          code: String(1000 + seq++),
          status: 'NO_SHOW',
        })
        .returning();
      if (!r) throw new Error('reservation');
      const [strike] = await db
        .insert(strikes)
        .values({
          buyerId,
          reservationId: r.id,
          reason: 'NO_SHOW',
          expiresAt: new Date(Date.now() + 90 * 86_400_000),
        })
        .returning();
      if (!strike) throw new Error('strike');
      return strike;
    }

    it('remove strike → soft delete + BUYER_STRIKE_REMOVE audit + fresh detail; second call 404', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const strike = await seedStrike(buyer.id);

      const res = await request(app.getHttpServer())
        .delete(`/admin/buyers/${buyer.id}/strikes/${strike.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      // Fresh detail: the strike no longer counts.
      expect(res.body.activeStrikes).toBe(0);
      expect(res.body.strikes).toEqual([]);

      // Soft delete, never a hard DELETE.
      const [row] = await db
        .select()
        .from(strikes)
        .where(eq(strikes.id, strike.id));
      expect(row).toBeTruthy();
      expect(row?.deletedAt).not.toBeNull();

      // Audit row with the removed strike's context.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, buyer.id));
      const removeAudit = audits.find(
        (a) => a.action === 'BUYER_STRIKE_REMOVE',
      );
      expect(removeAudit?.actorUserId).toBe(admin.id);
      expect(removeAudit?.payload).toMatchObject({
        strikeId: strike.id,
        reason: 'NO_SHOW',
      });

      // Idempotent-ish: the strike is already gone → 404 (documented).
      const again = await request(app.getHttpServer())
        .delete(`/admin/buyers/${buyer.id}/strikes/${strike.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(again.status).toBe(404);
    });

    it('remove strike IDOR shape: another buyer in the path → 404, strike untouched', async () => {
      const admin = await seedAdminToken();
      const owner = await seedBuyer();
      const other = await seedBuyer();
      const strike = await seedStrike(owner.id);

      const res = await request(app.getHttpServer())
        .delete(`/admin/buyers/${other.id}/strikes/${strike.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(404);

      const [row] = await db
        .select()
        .from(strikes)
        .where(eq(strikes.id, strike.id));
      expect(row?.deletedAt).toBeNull();
    });

    it('remove strike does NOT auto-unban: a banned buyer stays BANNED', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const strike = await seedStrike(buyer.id);
      await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Pauza.', days: 30 });

      const res = await request(app.getHttpServer())
        .delete(`/admin/buyers/${buyer.id}/strikes/${strike.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('BANNED');
      expect(res.body.effectiveStatus).toBe('BANNED');
    });

    // ——— D. O5 auto-ban at the strike threshold ———————————————————————————

    it('O5 auto-ban: the strike that reaches the threshold bans the buyer for 30d with a system BUYER_AUTO_BAN audit', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer();

      // Threshold − 1 pre-existing active strikes.
      const [prior] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date: belgradeToday(),
          code: '7001',
          status: 'NO_SHOW',
        })
        .returning();
      if (!prior) throw new Error('reservation');
      await db.insert(strikes).values({
        buyerId: buyer.id,
        reservationId: prior.id,
        reason: 'NO_SHOW',
        expiresAt: new Date(Date.now() + 90 * 86_400_000),
      });

      // The real flow earns strike #2: reserve, then cancel — the window opens
      // in +1h, so the −2h cutoff is already past ⇒ CANCELLED_LATE + strike.
      const reserveRes = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(reserveRes.status).toBe(201);
      const cancelRes = await request(app.getHttpServer())
        .post(`/reservations/${reserveRes.body.id}/cancel`)
        .set('authorization', `Bearer ${buyer.token}`);
      expect(cancelRes.status).toBe(201);
      expect(cancelRes.body.status).toBe('CANCELLED_LATE');

      // The buyer is now BANNED with a ~30d expiry.
      const [row] = await db
        .select()
        .from(buyers)
        .where(eq(buyers.id, buyer.id));
      expect(row?.status).toBe('BANNED');
      const banMs = row?.banExpiresAt?.getTime() ?? 0;
      const thirtyDays = 30 * 86_400_000;
      expect(banMs).toBeGreaterThan(Date.now() + thirtyDays - 60_000);
      expect(banMs).toBeLessThan(Date.now() + thirtyDays + 60_000);

      // System audit: no actor, strike count + expiry in the payload.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, buyer.id));
      const autoBan = audits.find((a) => a.action === 'BUYER_AUTO_BAN');
      expect(autoBan).toBeTruthy();
      expect(autoBan?.actorUserId).toBeNull();
      expect(autoBan?.payload).toMatchObject({ strikeCount: 2 });
      expect(
        (autoBan?.payload as { banExpiresAt?: string }).banExpiresAt,
      ).toBeTruthy();

      // Detail: banContext from the auto-ban → byName null (system).
      const detailRes = await request(app.getHttpServer())
        .get(`/admin/buyers/${buyer.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.effectiveStatus).toBe('BANNED');
      expect(detailRes.body.banContext).toMatchObject({ byName: null });
    });

    it('O5 auto-ban is idempotent: an already-banned buyer earning another strike gets no duplicate audit and keeps the permanent ban', async () => {
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer();

      // Reserve while ACTIVE, then ban permanently (direct write — the ban
      // endpoint's own reservation handling is Section E's concern).
      const reserveRes = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(reserveRes.status).toBe(201);
      await db
        .update(buyers)
        .set({ status: 'BANNED', banExpiresAt: null })
        .where(eq(buyers.id, buyer.id));
      const [prior] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date: belgradeToday(),
          code: '7002',
          status: 'NO_SHOW',
        })
        .returning();
      if (!prior) throw new Error('reservation');
      await db.insert(strikes).values({
        buyerId: buyer.id,
        reservationId: prior.id,
        reason: 'NO_SHOW',
        expiresAt: new Date(Date.now() + 90 * 86_400_000),
      });

      // Late cancel earns strike #2 — the threshold is reached, but the buyer
      // is already effectively banned: nothing may change.
      const cancelRes = await request(app.getHttpServer())
        .post(`/reservations/${reserveRes.body.id}/cancel`)
        .set('authorization', `Bearer ${buyer.token}`);
      expect(cancelRes.status).toBe(201);
      expect(cancelRes.body.status).toBe('CANCELLED_LATE');

      const [row] = await db
        .select()
        .from(buyers)
        .where(eq(buyers.id, buyer.id));
      expect(row?.status).toBe('BANNED');
      // The permanent ban is NOT downgraded to a timed one.
      expect(row?.banExpiresAt).toBeNull();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, buyer.id));
      expect(audits.filter((a) => a.action === 'BUYER_AUTO_BAN').length).toBe(
        0,
      );
    });

    // ——— E. Ban cancels the buyer's live reservations + buyer mail ————————

    it('ban cancels RESERVED via ADMIN_CANCEL: right status, inventory restored, no strike/token, COLLECTED untouched, count audited, buyer mailed; re-ban never double-cancels', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const offer = await seedPublishedOffer();

      // A live reservation through the real flow (decrements inventory 5 → 4).
      const reserveRes = await request(app.getHttpServer())
        .post('/reservations')
        .set('authorization', `Bearer ${buyer.token}`)
        .send({ dailyOfferId: offer.id });
      expect(reserveRes.status).toBe(201);
      const reservedId = reserveRes.body.id as string;

      // A COLLECTED reservation — must stay untouched.
      const [collected] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: offer.venueId,
          buyerId: buyer.id,
          date: belgradeToday(),
          code: '8001',
          status: 'COLLECTED',
        })
        .returning();
      if (!collected) throw new Error('reservation');

      const banRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Prevara pri preuzimanju.', days: 30 });
      expect(banRes.status).toBe(201);
      expect(banRes.body.status).toBe('BANNED');
      expect(banRes.body.activeReservations).toEqual([]);

      // The live reservation is cancelled with the no-fault status; the
      // collected one is untouched.
      const [cancelledRow] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, reservedId));
      expect(cancelledRow?.status).toBe('CANCELLED_ON_TIME');
      const [collectedRow] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, collected.id));
      expect(collectedRow?.status).toBe('COLLECTED');

      // Inventory returned to the pool.
      const [offerRow] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      expect(offerRow?.bagCountRemaining).toBe(5);

      // No strike, no priority token minted by the admin cancel.
      const strikeRows = await db
        .select()
        .from(strikes)
        .where(eq(strikes.buyerId, buyer.id));
      expect(strikeRows).toEqual([]);
      const tokenRows = await db
        .select()
        .from(priorityTokens)
        .where(eq(priorityTokens.buyerId, buyer.id));
      expect(tokenRows).toEqual([]);

      // Event log: ADMIN_CANCEL with actor ADMIN.
      const events = await db
        .select()
        .from(reservationEvents)
        .where(eq(reservationEvents.reservationId, reservedId));
      const adminCancel = events.filter((e) => e.event === 'ADMIN_CANCEL');
      expect(adminCancel.length).toBe(1);
      expect(adminCancel[0]?.actor).toBe('ADMIN');

      // Audit payload carries the cancel count.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, buyer.id),
            eq(auditEvents.action, 'BUYER_BAN'),
          ),
        );
      expect(audits.length).toBe(1);
      expect(audits[0]?.payload).toMatchObject({
        reason: 'Prevara pri preuzimanju.',
        cancelledReservationCount: 1,
      });

      // Buyer mail: best-effort, post-commit — one message to the buyer with
      // the reason in the body.
      expect(sentMails.length).toBe(1);
      expect(sentMails[0]?.to).toBe(buyer.email);
      expect(sentMails[0]?.text).toContain('Prevara pri preuzimanju.');

      // Idempotent re-ban: nothing left to cancel, no double restore.
      const reBanRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Prevara pri preuzimanju.', days: 90 });
      expect(reBanRes.status).toBe(201);
      const eventsAfter = await db
        .select()
        .from(reservationEvents)
        .where(eq(reservationEvents.reservationId, reservedId));
      expect(eventsAfter.filter((e) => e.event === 'ADMIN_CANCEL').length).toBe(
        1,
      );
      const [offerAfter] = await db
        .select()
        .from(dailyOffers)
        .where(eq(dailyOffers.id, offer.id));
      expect(offerAfter?.bagCountRemaining).toBe(5);
      const reBanAudits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, buyer.id),
            eq(auditEvents.action, 'BUYER_BAN'),
          ),
        );
      expect(reBanAudits.length).toBe(2);
      const second = reBanAudits.find(
        (a) => (a.payload as { days?: number | null }).days === 90,
      );
      expect(second?.payload).toMatchObject({ cancelledReservationCount: 0 });
    });

    it('permanent ban mail says „trajno"; timed ban mail carries the expiry date', async () => {
      const admin = await seedAdminToken();
      const permanent = await seedBuyer();
      const timed = await seedBuyer();

      await request(app.getHttpServer())
        .post(`/admin/buyers/${permanent.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Ozbiljna zloupotreba.' });
      await request(app.getHttpServer())
        .post(`/admin/buyers/${timed.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Ponovljeni nedolasci.', days: 30 });

      expect(sentMails.length).toBe(2);
      const permanentMail = sentMails.find((m) => m.to === permanent.email);
      const timedMail = sentMails.find((m) => m.to === timed.email);
      expect(permanentMail?.text).toContain('trajno');
      const expiry = new Date(Date.now() + 30 * 86_400_000);
      expect(timedMail?.text).toContain(String(expiry.getFullYear()));
    });

    it('ban mail HTML-escapes the admin-supplied reason in the html body (text stays raw)', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();

      const banRes = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: '<b>x</b>' });
      expect(banRes.status).toBe(201);

      expect(sentMails.length).toBe(1);
      expect(sentMails[0]?.html).toContain('&lt;b&gt;x&lt;/b&gt;');
      expect(sentMails[0]?.html).not.toContain('<b>x</b>');
      // The plain-text body needs no escaping — the reason arrives verbatim.
      expect(sentMails[0]?.text).toContain('<b>x</b>');
    });

    it('ban mail is rendered in the buyer STORED locale (ru buyer → Cyrillic mail)', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      await db
        .update(buyers)
        .set({ locale: 'ru' })
        .where(eq(buyers.id, buyer.id));

      const res = await request(app.getHttpServer())
        .post(`/admin/buyers/${buyer.id}/ban`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Повторные неявки.' });
      expect(res.status).toBe(201);

      expect(sentMails.length).toBe(1);
      expect(sentMails[0]?.subject).toMatch(/\p{Script=Cyrillic}/u);
    });

    it('ban on missing buyer → 404', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .post('/admin/buyers/00000000-0000-7000-8000-0000000000ff/ban')
        .set('authorization', `Bearer ${admin.token}`)
        .send({ reason: 'x' });
      expect(res.status).toBe(404);
    });

    it('unban on missing buyer → 404', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .delete('/admin/buyers/00000000-0000-7000-8000-0000000000ff/ban')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(404);
    });

    // ——— F. Security gate ——————————————————————

    it('authz matrix: every non-ADMIN role → 403, no token → 401 on each route (browse-all included)', async () => {
      const buyer = await seedBuyer();
      const chainOwner = await seedChainOwnerToken();
      const venueOwner = await seedVenueRoleToken('VENUE_OWNER');
      const venueStaff = await seedVenueRoleToken('VENUE_STAFF');
      const routes: Array<['get' | 'post' | 'delete', string]> = [
        // The browse-all list (no q) is exactly as guarded as the search.
        ['get', `/admin/buyers`],
        ['get', `/admin/buyers?q=abc`],
        ['get', `/admin/buyers/${buyer.id}`],
        [
          'delete',
          `/admin/buyers/${buyer.id}/strikes/00000000-0000-7000-8000-0000000000aa`,
        ],
        ['post', `/admin/buyers/${buyer.id}/ban`],
        ['delete', `/admin/buyers/${buyer.id}/ban`],
      ];
      const forbiddenTokens = [buyer.token, chainOwner, venueOwner, venueStaff];
      for (const [method, path] of routes) {
        for (const token of forbiddenTokens) {
          const res = await request(app.getHttpServer())
            [method](path)
            .set('authorization', `Bearer ${token}`)
            .send({ reason: 'x' });
          expect(res.status).toBe(403);
        }
        const anonRes = await request(app.getHttpServer())
          [method](path)
          .send({ reason: 'x' });
        expect(anonRes.status).toBe(401);
      }
    });

    it('expired and forged-signature tokens → 401 on list and detail', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const secret = process.env.JWT_ACCESS_SECRET ?? '';
      expect(secret.length).toBeGreaterThan(0);
      // Same claims shape as a real token — only the validity differs.
      const expired = jwt.sign({ sub: admin.id, kind: 'USER' }, secret, {
        expiresIn: -60,
      });
      const forged = jwt.sign(
        { sub: admin.id, kind: 'USER' },
        'wrong-secret-0123456789-abcdef-0123456789',
        { expiresIn: 900 },
      );
      for (const path of ['/admin/buyers', `/admin/buyers/${buyer.id}`]) {
        for (const token of [expired, forged]) {
          const res = await request(app.getHttpServer())
            .get(path)
            .set('authorization', `Bearer ${token}`);
          expect(res.status).toBe(401);
        }
        // Sanity: the genuine admin token passes the same guard.
        const ok = await request(app.getHttpServer())
          .get(path)
          .set('authorization', `Bearer ${admin.token}`);
        expect(ok.status).toBe(200);
      }
    });

    it('PII: neither browse-all nor detail ever carries a raw phone or a password hash', async () => {
      const admin = await seedAdminToken();
      const rawPhones = ['+381601111991', '+381601111992'];
      const [b1] = await db
        .insert(buyers)
        .values(buyerValues({ phone: rawPhones[0] }))
        .returning();
      await db.insert(buyers).values(buyerValues({ phone: rawPhones[1] }));
      if (!b1) throw new Error('buyer');

      const list = await request(app.getHttpServer())
        .get('/admin/buyers')
        .set('authorization', `Bearer ${admin.token}`);
      expect(list.status).toBe(200);
      const listBody = JSON.stringify(list.body);
      for (const phone of rawPhones) expect(listBody).not.toContain(phone);
      // buyerValues() seeds this exact placeholder hash.
      expect(listBody).not.toContain('test-placeholder-hash');
      expect(listBody).not.toContain('passwordHash');

      const detail = await request(app.getHttpServer())
        .get(`/admin/buyers/${b1.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(detail.status).toBe(200);
      const detailBody = JSON.stringify(detail.body);
      for (const phone of rawPhones) expect(detailBody).not.toContain(phone);
      expect(detailBody).not.toContain('test-placeholder-hash');
      expect(detailBody).not.toContain('passwordHash');
    });

    it('IDOR shape: a soft-deleted buyer 404s on detail exactly like a random UUID (no existence oracle)', async () => {
      const admin = await seedAdminToken();
      const [deleted] = await db
        .insert(buyers)
        .values(buyerValues({ deletedAt: new Date() }))
        .returning();
      if (!deleted) throw new Error('buyer');

      const deletedRes = await request(app.getHttpServer())
        .get(`/admin/buyers/${deleted.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      const randomRes = await request(app.getHttpServer())
        .get('/admin/buyers/00000000-0000-7000-8000-0000000000ff')
        .set('authorization', `Bearer ${admin.token}`);
      expect(deletedRes.status).toBe(404);
      expect(randomRes.status).toBe(404);
      // Identical bodies — a deleted account is indistinguishable from a
      // never-existing one.
      expect(deletedRes.body).toEqual(randomRes.body);
    });
  },
);
