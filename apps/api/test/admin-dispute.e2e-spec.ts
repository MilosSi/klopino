import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  auditEvents,
  billingItems,
  buyers,
  chainPricing,
  chains,
  dailyOffers,
  disputes,
  priorityTokens,
  reservationEvents,
  reservations,
  strikes,
  users,
  venues,
} from '@so/db/schema';
import { billingPeriodOf } from '@so/domain';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { MockStorageProvider } from './../src/infra/storage/providers/mock-storage.provider';
import { STORAGE_PROVIDER } from './../src/infra/storage/storage.types';

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Admin dispute: queue + detail + resolve-buyer/venue (e2e, DB)',
  () => {
    // Presign-failure seam: throws for one key so the admin detail must degrade
    // that photo to null (presignOrNull) instead of 500ing.
    class FailingKeyStorage extends MockStorageProvider {
      failKey: string | null = null;
      override async presignDownload(key: string) {
        if (key === this.failKey) throw new Error('presign backend down');
        return super.presignDownload(key);
      }
    }

    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    const storage = new FailingKeyStorage(900);

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(STORAGE_PROVIDER)
        .useValue(storage)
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
      storage.failKey = null;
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
      ]);
    });

    let seq = 0;
    function belgradeToday(): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date());
    }
    async function seedBuyer() {
      const phone = `+38160${String(seq++).padStart(7, '0')}`;
      const [b] = await db
        .insert(buyers)
        .values(buyerValues({ phone, name: 'Ana Anić' }))
        .returning();
      if (!b) throw new Error('buyer');
      return {
        id: b.id,
        phone,
        name: b.name,
        token: tokens.signAccess({ sub: b.id, kind: 'BUYER' }),
      };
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
    // NO_SHOW reservation (with a NO_SHOW strike) + an OPEN dispute, opened 1h
    // ago, no-show marked 2h ago → within the 24h dispute-resolution window.
    // `resolved: 'RESOLVED_VENUE' | 'RESOLVED_BUYER'` seeds the terminal variant.
    async function seedOpenDispute(
      buyerId: string,
      opts: {
        noShowMarkedMsAgo?: number;
        resolved?: 'RESOLVED_VENUE' | 'RESOLVED_BUYER' | 'AUTO_RESOLVED_BUYER';
        bagFee?: number;
        /** a future date puts the venue in trial (fee preview waived). */
        trialEndsAt?: Date;
        /** a PERCENT pricing row effective for the current period. */
        percentBp?: number;
        price?: number;
      } = {},
    ) {
      const pib = `86${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({
          name: 'Pekara Primer',
          pib,
          registrationNumber: pib,
          ...(opts.bagFee === undefined ? {} : { bagFee: opts.bagFee }),
        })
        .returning();
      if (!chain) throw new Error('chain');
      if (opts.percentBp !== undefined) {
        await db.insert(chainPricing).values({
          chainId: chain.id,
          feeModel: 'PERCENT',
          bagFee: null,
          bagFeePercentBp: opts.percentBp,
          monthlyFeePerVenue: 900,
          validFromPeriod: '2020-01',
        });
      }
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V',
          type: 'BAKERY',
          address: 'Knez Mihailova 5, Beograd',
          lat: 44,
          lng: 20,
          // Deliberately DIFFERENT from the chain's pib — proves the SUF
          // block reads the chain's PIB, not this stale venue-level one
          // (PIB is the legal entity's, i.e. the chain's).
          pib: `legacy-venue-pib-${pib}`,
          ...(opts.trialEndsAt === undefined
            ? {}
            : { trialEndsAt: opts.trialEndsAt }),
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
          bagCountRemaining: 4,
          price: opts.price ?? 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(now - 3 * 3600_000),
          windowEndUtc: new Date(now - 2 * 3600_000),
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
          status: 'NO_SHOW',
          noShowMarkedAt: new Date(
            now - (opts.noShowMarkedMsAgo ?? 2 * 3600_000),
          ),
        })
        .returning();
      if (!r) throw new Error('reservation');
      await db.insert(strikes).values({
        buyerId,
        reservationId: r.id,
        reason: 'NO_SHOW',
        expiresAt: new Date(now + 90 * 86400_000),
      });
      const [d] = await db
        .insert(disputes)
        .values({
          reservationId: r.id,
          status: opts.resolved ?? 'OPEN',
          openedAt: new Date(now - 3600_000),
          receiptPhotoKey: `receipts/${r.id}.png`,
          buyerDescription: 'Bio sam tamo u 18:05, lokal je bio zatvoren.',
          ...(opts.resolved
            ? { resolvedBy: 'admin@platform.test', resolvedAt: new Date(now) }
            : {}),
        })
        .returning();
      if (!d) throw new Error('dispute');
      return { reservation: r, dispute: d, venue, chain };
    }

    it('S7b resolve-buyer → COLLECTED, RESOLVED_BUYER, strike removed, one correction, audited', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { reservation, dispute } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ notes: 'Buyer confirmed.' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('RESOLVED_BUYER');
      expect(res.body.resolvedBy).toBe(admin.id);
      expect(res.body.resolvedAt).toBeTruthy();
      expect(res.body.reservationStatus).toBe('COLLECTED');

      const [d] = await db
        .select()
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(d?.status).toBe('RESOLVED_BUYER');
      expect(d?.resolvedBy).toBe(admin.id);
      expect(d?.resolvedAt).toBeTruthy();

      const [r] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reservation.id));
      expect(r?.status).toBe('COLLECTED');

      const corrections = await db
        .select()
        .from(billingItems)
        .where(
          and(
            eq(billingItems.reservationId, reservation.id),
            eq(billingItems.type, 'DISPUTE_CORRECTION'),
          ),
        );
      expect(corrections.length).toBe(1);

      const liveStrikes = await db
        .select()
        .from(strikes)
        .where(
          and(
            eq(strikes.reservationId, reservation.id),
            isNull(strikes.deletedAt),
          ),
        );
      expect(liveStrikes.length).toBe(0);

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, dispute.id));
      expect(audits.length).toBe(1);
      expect(audits[0]?.action).toBe('DISPUTE_RESOLVE_BUYER');
      expect(audits[0]?.actorUserId).toBe(admin.id);

      const adminEvents = await db
        .select()
        .from(reservationEvents)
        .where(
          and(
            eq(reservationEvents.reservationId, reservation.id),
            eq(reservationEvents.actor, 'ADMIN'),
          ),
        );
      expect(adminEvents.length).toBe(1);
    });

    it('S7c resolve-venue → NO_SHOW, RESOLVED_VENUE, buyer keeps one strike, audited', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { reservation, dispute } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('RESOLVED_VENUE');
      expect(res.body.reservationStatus).toBe('NO_SHOW');

      const [r] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reservation.id));
      expect(r?.status).toBe('NO_SHOW');

      const liveStrikes = await db
        .select()
        .from(strikes)
        .where(and(eq(strikes.buyerId, buyer.id), isNull(strikes.deletedAt)));
      expect(liveStrikes.length).toBe(1);
      expect(liveStrikes[0]?.reason).toBe('NO_SHOW');

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, dispute.id));
      expect(audits.length).toBe(1);
      expect(audits[0]?.action).toBe('DISPUTE_RESOLVE_VENUE');
      expect(audits[0]?.actorUserId).toBe(admin.id);
    });

    it('resolve-buyer past the 24h deadline → 409', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      // noShowMarkedAt 30h ago → deadline = now−6h; the dispute's openedAt (now−1h,
      // set by the seed) is past it, so the domain DISPUTE_RESOLVE_BUYER guard throws.
      const { dispute } = await seedOpenDispute(buyer.id, {
        noShowMarkedMsAgo: 30 * 3600_000,
      });
      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(res.status).toBe(409);
      // The dispute row must NOT have been mutated (the tx rolled back).
      const [d] = await db
        .select({ status: disputes.status })
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(d?.status).toBe('OPEN');
    });

    it('resolving a non-OPEN dispute (resolve twice) → second is 409 DISPUTE_NOT_OPEN', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id);

      const first = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(first.status).toBe(200);

      const second = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(second.status).toBe(409);
      expect(second.body.code).toBe('DISPUTE_NOT_OPEN');
    });

    it('detail returns presigned receiptPhotoUrl + suf block (SUF pib is the CHAIN pib)', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, chain } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(dispute.id);
      expect(res.body.status).toBe('OPEN');
      expect(typeof res.body.receiptPhotoUrl).toBe('string');
      expect(res.body.receiptPhotoUrl.length).toBeGreaterThan(0);
      // A fiscal receipt legally carries the LEGAL ENTITY's PIB — the chain's,
      // not the (now-legacy) venue-level one seeded above.
      expect(res.body.suf.pib).toBe(chain.pib);
      expect(res.body.suf.price).toBe(400);
      expect(res.body.suf.windowStartUtc).toBeTruthy();
      expect(res.body.suf.windowEndUtc).toBeTruthy();
    });

    it('detail billing.bagFee resolves effective-dated chain pricing, not the legacy column', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, chain } = await seedOpenDispute(buyer.id);
      // A pricing row effective for the CURRENT period must win over chains.bagFee.
      await db.insert(chainPricing).values({
        chainId: chain.id,
        bagFee: 55,
        monthlyFeePerVenue: 900,
        validFromPeriod: billingPeriodOf(new Date()),
      });

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.billing.bagFee).toBe(55);
    });

    it('PERCENT fee: preview == booked correction = 15 % of the offer snapshot price (450 → 68), not of a later price', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, reservation } = await seedOpenDispute(buyer.id, {
        percentBp: 1500,
        price: 450,
      });
      const preview = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(preview.status).toBe(200);
      expect(preview.body.billing.bagFee).toBe(68);

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ notes: 'Račun se poklapa.' });
      expect(res.status).toBe(200);
      const corrections = await db
        .select({ amount: billingItems.amount })
        .from(billingItems)
        .where(
          and(
            eq(billingItems.reservationId, reservation.id),
            eq(billingItems.type, 'DISPUTE_CORRECTION'),
          ),
        );
      expect(corrections).toEqual([{ amount: 68 }]);
    });

    it('FIXED fee: the correction books at the RESOLUTION period pricing (price changed after the bag day), preview == booked', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, reservation, chain } = await seedOpenDispute(buyer.id, {
        bagFee: 80,
      });
      // The chain's price is 120 for the current (resolution) period.
      await db.insert(chainPricing).values({
        chainId: chain.id,
        feeModel: 'FIXED',
        bagFee: 120,
        bagFeePercentBp: null,
        monthlyFeePerVenue: 900,
        validFromPeriod: billingPeriodOf(new Date()),
      });
      const preview = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(preview.body.billing.bagFee).toBe(120);

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ notes: 'Račun se poklapa.' });
      expect(res.status).toBe(200);
      const corrections = await db
        .select({ amount: billingItems.amount, period: billingItems.period })
        .from(billingItems)
        .where(
          and(
            eq(billingItems.reservationId, reservation.id),
            eq(billingItems.type, 'DISPUTE_CORRECTION'),
          ),
        );
      expect(corrections).toEqual([
        { amount: 120, period: billingPeriodOf(new Date()) },
      ]);
    });

    it('detail: code, buyerDescription, reservationCode/date, venue.chainName, decision deadline', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, reservation } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.code).toBe(`SP-${dispute.id.slice(-4).toUpperCase()}`);
      expect(res.body.buyerDescription).toBe(
        'Bio sam tamo u 18:05, lokal je bio zatvoren.',
      );
      expect(res.body.reservationCode).toBe(reservation.code);
      expect(res.body.reservationDate).toBe(reservation.date);
      expect(res.body.venue.name).toBe('V');
      expect(res.body.venue.address).toBe('Knez Mihailova 5, Beograd');
      expect(res.body.venue.chainName).toBe('Pekara Primer');
      // decisionDeadlineUtc = noShowMarkedAt + 24h, served as data.
      const noShowMarkedAt = reservation.noShowMarkedAt;
      if (!noShowMarkedAt) throw new Error('seed lost noShowMarkedAt');
      expect(new Date(res.body.decisionDeadlineUtc).getTime()).toBe(
        noShowMarkedAt.getTime() + 24 * 3600_000,
      );
    });

    it('detail: buyer block (masked phone, memberSince, activeStrikes, lostDisputes) — no raw PII', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      // One lost dispute in the buyer's history (RESOLVED_VENUE elsewhere).
      await seedOpenDispute(buyer.id, { resolved: 'RESOLVED_VENUE' });
      const { dispute } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.buyer.name).toBe('Ana Anić');
      expect(res.body.buyer.phoneMasked).toMatch(/^\+3816•{5}\d{2}$/);
      expect(res.body.buyer.memberSince).toBeTruthy();
      // Both seeds add a NO_SHOW strike (unexpired, not deleted).
      expect(res.body.buyer.activeStrikes).toBe(2);
      expect(res.body.buyer.lostDisputes).toBe(1);
      expect(JSON.stringify(res.body)).not.toContain(buyer.phone);
      expect(JSON.stringify(res.body)).not.toContain(buyer.id);
    });

    it('detail: billing carries the seeded chain bagFee + the current invoice period', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id, { bagFee: 95 });

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.billing.bagFee).toBe(95);
      // no trial on the seed venue → a correction would bill normally.
      expect(res.body.billing.waived).toBe(false);
      const now = new Date();
      expect(res.body.billing.period).toBe(
        `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`,
      );
    });

    it('detail: billing.waived is true while the venue is in trial', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id, {
        trialEndsAt: new Date(Date.now() + 30 * 86400_000),
      });

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.billing.waived).toBe(true);
      // The fee itself still crosses (the UI shows the waived note instead).
      expect(typeof res.body.billing.bagFee).toBe('number');
    });

    it('detail: billing.waived is keyed to the BAG day, not the preview instant', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      // The seed's window opened 3h ago; the trial ended 1h ago — the bag
      // happened in trial, so the correction a resolution would book now is
      // still waived (preview == apply-effects).
      const { dispute } = await seedOpenDispute(buyer.id, {
        trialEndsAt: new Date(Date.now() - 3600_000),
      });

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.billing.waived).toBe(true);
    });

    it('detail: venueHistory reflects the venue 30d outcomes + dispute counters', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      // The seed venue has exactly one terminal outcome: this NO_SHOW.
      expect(res.body.venueHistory.noShowCount30d).toBe(1);
      expect(res.body.venueHistory.soldTotal30d).toBe(0);
      expect(res.body.venueHistory.noShowRate30d).toBe(1);
      expect(res.body.venueHistory.disputesOpen).toBe(1);
      expect(res.body.venueHistory.disputesProvenFalse).toBe(0);
      expect(res.body.venueHistory.noShowFlagged).toBe(true);
      expect(res.body.venueHistory.terminationThreshold).toBe(2);
      // No venue cancels seeded → weighted score over 1 terminal outcome = 0.
      expect(res.body.venueHistory.reliabilityScore).toBe(0);
    });

    it('detail: a presign failure degrades the photo to null, never a 500', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, reservation } = await seedOpenDispute(buyer.id);
      storage.failKey = `receipts/${reservation.id}.png`;

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.receiptPhotoUrl).toBeNull();
      expect(res.body.bagPhotoUrl).toBeNull();
    });

    it('a non-UUID :id yields 400 (ParseUUIDPipe), not a 500', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .get('/admin/disputes/not-a-uuid')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(400);
    });

    it('queue: envelope with the enriched OPEN item (code, venue, buyer, window, deadline)', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute, reservation, venue } = await seedOpenDispute(buyer.id);

      const res = await request(app.getHttpServer())
        .get('/admin/disputes')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.items.length).toBe(1);
      expect(res.body.total).toBe(1);
      expect(res.body.openCount).toBe(1);
      expect(res.body.allCount).toBe(1);
      expect(res.body.overdueCount).toBe(0);
      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(12);

      const item = res.body.items[0];
      expect(item.id).toBe(dispute.id);
      expect(item.code).toBe(`SP-${dispute.id.slice(-4).toUpperCase()}`);
      expect(item.venue).toEqual({
        id: venue.id,
        name: 'V',
        address: 'Knez Mihailova 5, Beograd',
      });
      expect(item.buyerName).toBe('Ana Anić');
      expect(item.buyerPhoneMasked).toMatch(/^\+3816•{5}\d{2}$/);
      expect(item.reservationDate).toBe(reservation.date);
      expect(item.windowStartUtc).toBeTruthy();
      expect(item.windowEndUtc).toBeTruthy();
      const noShowMarkedAt = reservation.noShowMarkedAt;
      if (!noShowMarkedAt) throw new Error('seed lost noShowMarkedAt');
      expect(new Date(item.decisionDeadlineUtc).getTime()).toBe(
        noShowMarkedAt.getTime() + 24 * 3600_000,
      );
      expect(item.status).toBe('OPEN');
      // Raw PII never crosses: full phone and buyer id are absent everywhere.
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain(buyer.phone);
      expect(serialized).not.toContain(buyer.id);
    });

    it('queue: filter=open (default) excludes resolved; filter=all includes them open-first', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const resolved = await seedOpenDispute(buyer.id, {
        resolved: 'RESOLVED_VENUE',
      });
      const open = await seedOpenDispute(buyer.id);

      const openRes = await request(app.getHttpServer())
        .get('/admin/disputes')
        .set('authorization', `Bearer ${admin.token}`);
      expect(openRes.status).toBe(200);
      expect(openRes.body.items.length).toBe(1);
      expect(openRes.body.items[0].id).toBe(open.dispute.id);
      expect(openRes.body.total).toBe(1);
      expect(openRes.body.openCount).toBe(1);
      expect(openRes.body.allCount).toBe(2);

      const allRes = await request(app.getHttpServer())
        .get('/admin/disputes?filter=all')
        .set('authorization', `Bearer ${admin.token}`);
      expect(allRes.status).toBe(200);
      expect(allRes.body.items.length).toBe(2);
      expect(allRes.body.total).toBe(2);
      // Open-first even though the resolved one was opened earlier.
      expect(allRes.body.items[0].id).toBe(open.dispute.id);
      expect(allRes.body.items[1].id).toBe(resolved.dispute.id);
      expect(allRes.body.items[1].status).toBe('RESOLVED_VENUE');
    });

    it('queue: server-side pagination (3 open, pageSize 2 → page 2 has 1)', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      await seedOpenDispute(buyer.id);
      await seedOpenDispute(buyer.id);
      await seedOpenDispute(buyer.id);

      const page1 = await request(app.getHttpServer())
        .get('/admin/disputes?page=1&pageSize=2')
        .set('authorization', `Bearer ${admin.token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.items.length).toBe(2);
      expect(page1.body.total).toBe(3);
      expect(page1.body.page).toBe(1);
      expect(page1.body.pageSize).toBe(2);

      const page2 = await request(app.getHttpServer())
        .get('/admin/disputes?page=2&pageSize=2')
        .set('authorization', `Bearer ${admin.token}`);
      expect(page2.status).toBe(200);
      expect(page2.body.items.length).toBe(1);
      expect(page2.body.total).toBe(3);
      expect(page2.body.page).toBe(2);
      // No overlap between pages.
      const ids = [...page1.body.items, ...page2.body.items].map(
        (i: { id: string }) => i.id,
      );
      expect(new Set(ids).size).toBe(3);
    });

    it('queue: overdueCount counts OPEN disputes past the 24h decision deadline', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      // No-show marked 25h ago → deadline passed an hour ago.
      await seedOpenDispute(buyer.id, { noShowMarkedMsAgo: 25 * 3600_000 });
      // Fresh one — well within the window.
      await seedOpenDispute(buyer.id);
      // Resolved disputes never count as overdue even with an old no-show.
      await seedOpenDispute(buyer.id, {
        noShowMarkedMsAgo: 30 * 3600_000,
        resolved: 'RESOLVED_VENUE',
      });

      const res = await request(app.getHttpServer())
        .get('/admin/disputes')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.openCount).toBe(2);
      expect(res.body.allCount).toBe(3);
      expect(res.body.overdueCount).toBe(1);
    });

    it('queue: an invalid query (pageSize over the 50 cap) → 400', async () => {
      const admin = await seedAdminToken();
      const res = await request(app.getHttpServer())
        .get('/admin/disputes?pageSize=51')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(400);
    });

    // ——— decision override (storno) ———

    it('override VENUE→BUYER: COLLECTED, strike removed, correction booked, token minted, audited', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { reservation, dispute, venue } = await seedOpenDispute(buyer.id);

      const resolved = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(resolved.status).toBe(200);

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER', reason: 'Naknadno dostavljen fiskalni račun.' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('RESOLVED_BUYER');
      expect(res.body.resolvedBy).toBe(admin.id);
      expect(res.body.reservationStatus).toBe('COLLECTED');

      const [d] = await db
        .select()
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(d?.status).toBe('RESOLVED_BUYER');
      expect(d?.statusBeforeOverride).toBe('RESOLVED_VENUE');
      expect(d?.overriddenBy).toBe(admin.id);
      expect(d?.overriddenAt).toBeTruthy();
      expect(d?.overrideReason).toBe('Naknadno dostavljen fiskalni račun.');
      // The overriding admin becomes the effective decision-maker.
      expect(d?.resolvedBy).toBe(admin.id);

      const [r] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reservation.id));
      expect(r?.status).toBe('COLLECTED');

      const liveStrikes = await db
        .select()
        .from(strikes)
        .where(
          and(
            eq(strikes.reservationId, reservation.id),
            isNull(strikes.deletedAt),
          ),
        );
      expect(liveStrikes.length).toBe(0);

      const corrections = await db
        .select()
        .from(billingItems)
        .where(
          and(
            eq(billingItems.reservationId, reservation.id),
            eq(billingItems.type, 'DISPUTE_CORRECTION'),
          ),
        );
      expect(corrections.length).toBe(1);

      // O13: the buyer's win (even via storno) mints a priority token.
      const tokens = await db
        .select()
        .from(priorityTokens)
        .where(eq(priorityTokens.sourceReservationId, reservation.id));
      expect(tokens.length).toBe(1);
      expect(tokens[0]?.source).toBe('DISPUTE_WON');
      expect(tokens[0]?.deletedAt).toBeNull();

      const [v] = await db
        .select({ collected: venues.collectedBagsTotal })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(v?.collected).toBe(1);

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, dispute.id));
      expect(audits.map((a) => a.action).sort()).toEqual([
        'DISPUTE_OVERRIDE_BUYER',
        'DISPUTE_RESOLVE_VENUE',
      ]);
      const override = audits.find(
        (a) => a.action === 'DISPUTE_OVERRIDE_BUYER',
      );
      expect(override?.actorUserId).toBe(admin.id);
      expect(override?.payload).toEqual({
        from: 'RESOLVED_VENUE',
        to: 'RESOLVED_BUYER',
        reason: 'Naknadno dostavljen fiskalni račun.',
      });

      // Both admin decisions are on the reservation's append-only event log.
      const adminEvents = await db
        .select()
        .from(reservationEvents)
        .where(
          and(
            eq(reservationEvents.reservationId, reservation.id),
            eq(reservationEvents.actor, 'ADMIN'),
          ),
        );
      expect(adminEvents.map((e) => e.event).sort()).toEqual([
        'DISPUTE_OVERRIDE_BUYER',
        'DISPUTE_RESOLVE_VENUE',
      ]);
    });

    it('override BUYER→VENUE: NO_SHOW again, strike restored, negative reversal row, bags decremented, unspent token revoked', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { reservation, dispute, venue } = await seedOpenDispute(buyer.id);

      const resolved = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      expect(resolved.status).toBe(200);

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'VENUE', reason: 'Račun se pokazao falsifikovanim.' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('RESOLVED_VENUE');
      expect(res.body.reservationStatus).toBe('NO_SHOW');

      const [d] = await db
        .select()
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(d?.status).toBe('RESOLVED_VENUE');
      expect(d?.statusBeforeOverride).toBe('RESOLVED_BUYER');

      const [r] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reservation.id));
      expect(r?.status).toBe('NO_SHOW');

      // The strike is RESTORED (soft delete cleared), not re-issued.
      const allStrikes = await db
        .select()
        .from(strikes)
        .where(eq(strikes.reservationId, reservation.id));
      expect(allStrikes.length).toBe(1);
      expect(allStrikes[0]?.deletedAt).toBeNull();

      // Billing stays append-only: correction + NEW negative reversal, net 0.
      const feeItems = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.reservationId, reservation.id));
      const byType = Object.fromEntries(
        feeItems.map((item) => [item.type, item.amount]),
      );
      expect(byType).toEqual({
        DISPUTE_CORRECTION: 80,
        DISPUTE_CORRECTION_REVERSAL: -80,
      });

      const [v] = await db
        .select({ collected: venues.collectedBagsTotal })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(v?.collected).toBe(0);

      // The unspent O13 token is revoked (soft-deleted).
      const tokens = await db
        .select()
        .from(priorityTokens)
        .where(eq(priorityTokens.sourceReservationId, reservation.id));
      expect(tokens.length).toBe(1);
      expect(tokens[0]?.deletedAt).not.toBeNull();
    });

    it('override BUYER→VENUE with a SPENT token: the token stays untouched', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { reservation, dispute } = await seedOpenDispute(buyer.id);

      await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});
      // The buyer already spent the token on a priority reservation.
      await db
        .update(priorityTokens)
        .set({ consumedReservationId: reservation.id })
        .where(eq(priorityTokens.sourceReservationId, reservation.id));

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'VENUE', reason: 'Račun se pokazao falsifikovanim.' });
      expect(res.status).toBe(200);

      const tokens = await db
        .select()
        .from(priorityTokens)
        .where(eq(priorityTokens.sourceReservationId, reservation.id));
      expect(tokens.length).toBe(1);
      expect(tokens[0]?.deletedAt).toBeNull();
    });

    it('override on an AUTO_RESOLVED_BUYER dispute → VENUE is allowed', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { reservation, dispute } = await seedOpenDispute(buyer.id, {
        resolved: 'AUTO_RESOLVED_BUYER',
      });
      // Mirror the auto-resolve outcome the swipe path would have written.
      await db
        .update(reservations)
        .set({ status: 'COLLECTED' })
        .where(eq(reservations.id, reservation.id));
      await db
        .update(strikes)
        .set({ deletedAt: new Date() })
        .where(eq(strikes.reservationId, reservation.id));

      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({
          to: 'VENUE',
          reason: 'Swipe je bio sa pozajmljenog telefona.',
        });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('RESOLVED_VENUE');
      expect(res.body.reservationStatus).toBe('NO_SHOW');

      const [d] = await db
        .select()
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(d?.statusBeforeOverride).toBe('AUTO_RESOLVED_BUYER');

      const allStrikes = await db
        .select()
        .from(strikes)
        .where(eq(strikes.reservationId, reservation.id));
      expect(allStrikes[0]?.deletedAt).toBeNull();
    });

    it('override guards: OPEN → 409 NOT_RESOLVED; same outcome → 409; second override → 409; row untouched', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id);

      // Still OPEN — overriding has nothing to reverse.
      const open = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER', reason: 'valid reason' });
      expect(open.status).toBe(409);
      expect(open.body.code).toBe('DISPUTE_NOT_RESOLVED');

      await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});

      // Same outcome — RESOLVED_VENUE stays RESOLVED_VENUE.
      const same = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'VENUE', reason: 'valid reason' });
      expect(same.status).toBe(409);
      expect(same.body.code).toBe('DISPUTE_OVERRIDE_SAME_OUTCOME');
      const [before] = await db
        .select({ overriddenAt: disputes.overriddenAt })
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(before?.overriddenAt).toBeNull();

      const first = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER', reason: 'valid reason' });
      expect(first.status).toBe(200);

      // One override max — even though a second one WOULD change the outcome.
      const second = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'VENUE', reason: 'valid reason' });
      expect(second.status).toBe(409);
      expect(second.body.code).toBe('DISPUTE_ALREADY_OVERRIDDEN');
    });

    it('override on an AUTO_RESOLVED_BUYER dispute → BUYER is the same outcome (409)', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id, {
        resolved: 'AUTO_RESOLVED_BUYER',
      });
      const res = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER', reason: 'valid reason' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DISPUTE_OVERRIDE_SAME_OUTCOME');
    });

    it('override validation: missing reason and a sub-5-char reason → 400', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id, {
        resolved: 'RESOLVED_VENUE',
      });
      const missing = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER' });
      expect(missing.status).toBe(400);
      const short = await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER', reason: 'abcd' });
      expect(short.status).toBe(400);
    });

    it('detail: override block (date + prior status + reason, no admin id) and resolvedByName', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      const { dispute } = await seedOpenDispute(buyer.id);

      await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({});

      const beforeOverride = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(beforeOverride.status).toBe(200);
      expect(beforeOverride.body.override).toBeNull();
      // The seeded admin's display name ("A") resolves from its uuid.
      expect(beforeOverride.body.resolvedByName).toBe('A');

      await request(app.getHttpServer())
        .patch(`/admin/disputes/${dispute.id}/override`)
        .set('authorization', `Bearer ${admin.token}`)
        .send({ to: 'BUYER', reason: 'Naknadno dostavljen fiskalni račun.' });

      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('RESOLVED_BUYER');
      expect(res.body.override).toBeTruthy();
      expect(res.body.override.statusBeforeOverride).toBe('RESOLVED_VENUE');
      expect(res.body.override.reason).toBe(
        'Naknadno dostavljen fiskalni račun.',
      );
      expect(res.body.override.overriddenAt).toBeTruthy();
      expect('overriddenBy' in res.body.override).toBe(false);
    });

    it('detail: a legacy non-uuid resolvedBy degrades resolvedByName to null', async () => {
      const admin = await seedAdminToken();
      const buyer = await seedBuyer();
      // The seed writes resolvedBy 'admin@platform.test' for resolved variants.
      const { dispute } = await seedOpenDispute(buyer.id, {
        resolved: 'RESOLVED_VENUE',
      });
      const res = await request(app.getHttpServer())
        .get(`/admin/disputes/${dispute.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.resolvedBy).toBe('admin@platform.test');
      expect(res.body.resolvedByName).toBeNull();
    });

    it('authz: BUYER → 403, CHAIN_OWNER → 403, no token → 401 (resolve + queue)', async () => {
      const buyer = await seedBuyer();
      const chainOwner = await seedChainOwnerToken();
      const { dispute } = await seedOpenDispute(buyer.id);

      // queue
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/disputes')
            .set('authorization', `Bearer ${buyer.token}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/disputes')
            .set('authorization', `Bearer ${chainOwner}`)
        ).status,
      ).toBe(403);
      expect(
        (await request(app.getHttpServer()).get('/admin/disputes')).status,
      ).toBe(401);
      // The role wall holds regardless of query params (filter=all included).
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/disputes?filter=all')
            .set('authorization', `Bearer ${buyer.token}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/disputes?filter=all')
            .set('authorization', `Bearer ${chainOwner}`)
        ).status,
      ).toBe(403);

      // resolve
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
            .set('authorization', `Bearer ${buyer.token}`)
            .send({})
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
            .set('authorization', `Bearer ${chainOwner}`)
            .send({})
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/resolve-buyer`)
            .send({})
        ).status,
      ).toBe(401);

      // detail (GET :id) — all four routes are class-guarded; assert it too
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/disputes/${dispute.id}`)
            .set('authorization', `Bearer ${buyer.token}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/disputes/${dispute.id}`)
            .set('authorization', `Bearer ${chainOwner}`)
        ).status,
      ).toBe(403);

      // resolve-venue — the other mutation, not just resolve-buyer
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
            .set('authorization', `Bearer ${buyer.token}`)
            .send({})
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/resolve-venue`)
            .set('authorization', `Bearer ${chainOwner}`)
            .send({})
        ).status,
      ).toBe(403);

      // override (storno) — the role wall holds on the new mutation too
      const overrideBody = { to: 'BUYER', reason: 'valid reason' };
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/override`)
            .set('authorization', `Bearer ${buyer.token}`)
            .send(overrideBody)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/override`)
            .set('authorization', `Bearer ${chainOwner}`)
            .send(overrideBody)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/disputes/${dispute.id}/override`)
            .send(overrideBody)
        ).status,
      ).toBe(401);
    });
  },
);
