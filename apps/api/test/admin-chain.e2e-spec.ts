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
  invoices,
  pushEvents,
  reservations,
  users,
  venues,
} from '@so/db/schema';
import { billingPeriodOf, nextBillingPeriod } from '@so/domain';
import argon2 from 'argon2';
import { and, asc, eq } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { AdminChainService } from './../src/admin/admin-chain.service';
import { TokenService } from './../src/auth/token.service';
import { InvoiceService } from './../src/billing/invoice.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { MockStorageProvider } from './../src/infra/storage/providers/mock-storage.provider';
import { STORAGE_PROVIDER } from './../src/infra/storage/storage.types';
import { ReservationService } from './../src/reservation/reservation.service';
import { buyerValues } from './fixtures';

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

// Fixed instants for the effective-dated pricing proofs (same technique as the
// invoice e2e: `now` is injected into the services, never faked globally).
const JULY_NOW = new Date('2026-07-15T18:00:00Z');
const AUGUST_NOW = new Date('2026-08-05T18:00:00Z');

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Admin chains: list + detail + pricing + terminate (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    let chainSvc: AdminChainService;
    let reservationSvc: ReservationService;
    let invoiceSvc: InvoiceService;
    let storage: MockStorageProvider;

    beforeAll(async () => {
      storage = new MockStorageProvider(900);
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
      chainSvc = moduleRef.get(AdminChainService);
      reservationSvc = moduleRef.get(ReservationService);
      invoiceSvc = moduleRef.get(InvoiceService);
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
        'chain_pricing',
        'venues',
        'users',
        'buyers',
        'daily_offers',
        'reservations',
        'reservation_events',
        'billing_items',
        'invoices',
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
    function daysAgoISO(days: number): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Belgrade',
      }).format(new Date(Date.now() - days * 24 * 3600_000));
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
    async function seedChain(opts?: {
      name?: string;
      pib?: string;
      bagFee?: number;
      monthlyFeePerVenue?: number;
      ownerEmail?: string | null;
      ownerName?: string;
      backfillPeriod?: string;
    }) {
      const pib = opts?.pib ?? `85${String(seq++).padStart(6, '0')}`;
      const [chain] = await db
        .insert(chains)
        .values({
          name: opts?.name ?? `Lanac ${seq}`,
          pib,
          registrationNumber: pib,
          bagFee: opts?.bagFee ?? 80,
          monthlyFeePerVenue: opts?.monthlyFeePerVenue ?? 1200,
        })
        .returning();
      if (!chain) throw new Error('chain');
      // Mirror the migration backfill: one pricing row from the creation period.
      await db.insert(chainPricing).values({
        chainId: chain.id,
        bagFee: opts?.bagFee ?? 80,
        monthlyFeePerVenue: opts?.monthlyFeePerVenue ?? 1200,
        validFromPeriod: opts?.backfillPeriod ?? '2026-01',
      });
      let owner: typeof users.$inferSelect | undefined;
      if (opts?.ownerEmail !== null) {
        const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
        [owner] = await db
          .insert(users)
          .values({
            chainId: chain.id,
            email: opts?.ownerEmail ?? `owner${seq++}@x.test`,
            passwordHash,
            name: opts?.ownerName ?? 'Gazda',
            role: 'CHAIN_OWNER',
            passwordSetAt: new Date(),
          })
          .returning();
      }
      return { chain, owner };
    }
    async function seedVenue(
      chainId: string,
      opts?: {
        name?: string;
        status?: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
      },
    ) {
      const pib = `86${String(seq++).padStart(6, '0')}`;
      const [venue] = await db
        .insert(venues)
        .values({
          chainId,
          name: opts?.name ?? `Lokal ${seq}`,
          type: 'BAKERY',
          address: 'Adresa 1',
          lat: 44,
          lng: 20,
          pib,
          status: opts?.status ?? 'ACTIVE',
        })
        .returning();
      if (!venue) throw new Error('venue');
      return venue;
    }
    async function seedBuyer() {
      const [b] = await db
        .insert(buyers)
        .values(
          buyerValues({ phone: `+38160${String(seq++).padStart(7, '0')}` }),
        )
        .returning();
      if (!b) throw new Error('buyer');
      return b;
    }
    async function seedChainOwnerToken() {
      const { chain, owner } = await seedChain({});
      if (!owner) throw new Error('owner');
      return {
        chainId: chain.id,
        token: tokens.signAccess({ sub: owner.id, kind: 'USER' }),
      };
    }
    async function seedBuyerToken() {
      const b = await seedBuyer();
      return tokens.signAccess({ sub: b.id, kind: 'BUYER' });
    }
    /** Insert reservations with given statuses on a given Belgrade date. */
    async function seedOutcomes(
      venueId: string,
      date: string,
      statuses: readonly (typeof reservations.$inferInsert.status)[],
    ) {
      const buyer = await seedBuyer();
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date,
          bagCountTotal: 50,
          bagCountRemaining: 1,
          price: 400,
          status: 'PUBLISHED',
          windowStartUtc: new Date(Date.now() - 3600_000),
          windowEndUtc: new Date(Date.now() + 3600_000),
        })
        .returning();
      if (!offer) throw new Error('offer');
      const inserted = await db
        .insert(reservations)
        .values(
          statuses.map((status, i) => ({
            dailyOfferId: offer.id,
            venueId,
            buyerId: buyer.id,
            date,
            code: String(1000 + seq * 89 + i).slice(-4),
            status,
          })),
        )
        .returning({ id: reservations.id });
      return inserted;
    }
    /** Seed a RESERVED reservation and collect it at `collectAt` (→ BAG_FEE). */
    async function collectBagAt(venueId: string, collectAt: Date) {
      const day = `2026-0${collectAt.getUTCMonth() >= 7 ? 8 : 7}-${String((seq % 27) + 1).padStart(2, '0')}`;
      const offer = first(
        await db
          .insert(dailyOffers)
          .values({
            category: 'STANDARD',
            venueId,
            date: day,
            bagCountTotal: 1,
            bagCountRemaining: 0,
            price: 400,
            windowStartUtc: new Date('2026-07-01T17:30:00Z'),
            windowEndUtc: new Date('2026-08-31T20:00:00Z'),
          })
          .returning(),
        'offer',
      );
      const buyer = await seedBuyer();
      const res = first(
        await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId,
            buyerId: buyer.id,
            date: day,
            code: String(9000 + seq++).slice(-4),
          })
          .returning(),
        'reservation',
      );
      await reservationSvc.apply(
        res.id,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        collectAt,
      );
      return res.id;
    }
    const authed = (
      method: 'get' | 'patch' | 'post',
      path: string,
      token: string,
    ) =>
      request(app.getHttpServer())
        [method](path)
        .set('authorization', `Bearer ${token}`);

    // ---- list ----

    it('list: envelope, name asc, ownerEmail, venueCount, 30d aggregates, current pricing', async () => {
      const admin = await seedAdminToken();
      const a = await seedChain({
        name: 'Alfa pekare',
        ownerEmail: 'alfa@x.test',
        bagFee: 90,
        monthlyFeePerVenue: 1500,
      });
      const v1 = await seedVenue(a.chain.id);
      await seedVenue(a.chain.id, { status: 'SUSPENDED' });
      // 30d window: 3 sold (2 collected + 1 auto-closed) + 1 no-show inside,
      // and old outcomes outside the window that must NOT count.
      await seedOutcomes(v1.id, belgradeToday(), [
        'COLLECTED',
        'COLLECTED',
        'AUTO_CLOSED',
        'NO_SHOW',
      ]);
      await seedOutcomes(v1.id, daysAgoISO(40), ['NO_SHOW', 'NO_SHOW']);
      const b = await seedChain({ name: 'Beta pekare', ownerEmail: null });

      const res = await authed('get', '/admin/chains', admin.token);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(12);
      expect(res.body.items.map((c: { name: string }) => c.name)).toEqual([
        'Alfa pekare',
        'Beta pekare',
      ]);
      const [alfa, beta] = res.body.items;
      expect(alfa.id).toBe(a.chain.id);
      expect(alfa.ownerEmail).toBe('alfa@x.test');
      expect(alfa.venueCount).toBe(2);
      expect(alfa.soldTotal).toBe(3);
      expect(alfa.noShowCount).toBe(1);
      expect(alfa.noShowRate).toBeCloseTo(0.25, 5);
      // Exactly 25% is not a red flag: the domain rule is strictly above.
      expect(alfa.noShowFlagged).toBe(false);
      expect(alfa.bagFee).toBe(90);
      expect(alfa.monthlyFeePerVenue).toBe(1500);
      expect(alfa.status).toBe('ACTIVE');
      expect(beta.id).toBe(b.chain.id);
      expect(beta.ownerEmail).toBeNull();
      expect(beta.venueCount).toBe(0);
      expect(beta.soldTotal).toBe(0);
      expect(beta.noShowRate).toBeNull();
      expect(beta.noShowFlagged).toBe(false);
    });

    it('list: q matches chain name, PIB and owner e-mail', async () => {
      const admin = await seedAdminToken();
      const target = await seedChain({
        name: 'Zlatni Klas',
        pib: '444555666',
        ownerEmail: 'vlasnik@zlatni.test',
      });
      await seedChain({ name: 'Druga firma', ownerEmail: 'x@y.test' });

      for (const q of ['zlatni klas', '44455', 'vlasnik@zlatni']) {
        const res = await authed(
          'get',
          `/admin/chains?q=${encodeURIComponent(q)}`,
          admin.token,
        );
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        expect(res.body.items[0].id).toBe(target.chain.id);
      }
    });

    it('list: noShowRate sort ranks worst first (nulls last); pagination works', async () => {
      const admin = await seedAdminToken();
      const bad = await seedChain({ name: 'C-lose' });
      const badVenue = await seedVenue(bad.chain.id);
      await seedOutcomes(badVenue.id, belgradeToday(), [
        'NO_SHOW',
        'COLLECTED',
      ]);
      const mild = await seedChain({ name: 'A-blage' });
      const mildVenue = await seedVenue(mild.chain.id);
      await seedOutcomes(mildVenue.id, belgradeToday(), [
        'NO_SHOW',
        'COLLECTED',
        'COLLECTED',
        'COLLECTED',
      ]);
      await seedChain({ name: 'B-prazan' }); // no outcomes → null rate, last

      const res = await authed(
        'get',
        '/admin/chains?sort=noShowRate',
        admin.token,
      );
      expect(res.status).toBe(200);
      expect(res.body.items.map((c: { name: string }) => c.name)).toEqual([
        'C-lose',
        'A-blage',
        'B-prazan',
      ]);

      const page2 = await authed(
        'get',
        '/admin/chains?sort=noShowRate&page=2&pageSize=2',
        admin.token,
      );
      expect(page2.body.total).toBe(3);
      expect(page2.body.items.map((c: { name: string }) => c.name)).toEqual([
        'B-prazan',
      ]);
    });

    // ---- detail ----

    it('detail: chain block, kpi (30d + all-time disputes + invoice total), redFlag, owner, venues', async () => {
      const admin = await seedAdminToken();
      const { chain, owner } = await seedChain({
        name: 'Detaljni lanac',
        ownerEmail: 'gazda@detaljni.test',
        ownerName: 'Pera Perić',
      });
      const worst = await seedVenue(chain.id, { name: 'Loš lokal' });
      const fine = await seedVenue(chain.id, { name: 'Dobar lokal' });
      await seedVenue(chain.id, { name: 'Novi', status: 'ONBOARDING' });
      // worst: 2 no-show / 4 terminal = 0.5; fine: 0 / 6 —
      // chain aggregate: 2 / 10 = 0.2 (below the 25% flag).
      const worstRows = await seedOutcomes(worst.id, belgradeToday(), [
        'NO_SHOW',
        'NO_SHOW',
        'COLLECTED',
        'AUTO_CLOSED',
      ]);
      await seedOutcomes(fine.id, belgradeToday(), [
        'COLLECTED',
        'COLLECTED',
        'COLLECTED',
        'COLLECTED',
        'COLLECTED',
        'AUTO_CLOSED',
      ]);
      // Disputes: one OPEN + one proven-false (all-time predicate).
      const [d1, d2] = worstRows;
      if (!d1 || !d2) throw new Error('rows');
      await db.insert(disputes).values([
        { reservationId: d1.id, status: 'OPEN', openedAt: new Date() },
        {
          reservationId: d2.id,
          status: 'AUTO_RESOLVED_BUYER',
          openedAt: new Date(),
        },
      ]);
      // Current-period billing items → invoice total 80 + 80 + 1200 = 1360.
      const period = billingPeriodOf(new Date());
      await db.insert(billingItems).values([
        { venueId: worst.id, type: 'BAG_FEE', amount: 80, period },
        { venueId: fine.id, type: 'BAG_FEE', amount: 80, period },
        { venueId: fine.id, type: 'MONTHLY_FEE', amount: 1200, period },
      ]);

      const res = await authed('get', `/admin/chains/${chain.id}`, admin.token);
      expect(res.status).toBe(200);
      expect(res.body.chain).toMatchObject({
        id: chain.id,
        name: 'Detaljni lanac',
        pib: chain.pib,
        registrationNumber: chain.registrationNumber,
        status: 'ACTIVE',
      });
      expect(res.body.kpi.venueCounts).toEqual({
        ACTIVE: 2,
        ONBOARDING: 1,
        SUSPENDED: 0,
        TERMINATED: 0,
      });
      expect(res.body.kpi.soldTotal30d).toBe(8);
      expect(res.body.kpi.noShowCount30d).toBe(2);
      expect(res.body.kpi.noShowRate30d).toBeCloseTo(0.2, 5);
      expect(res.body.kpi.disputesOpen).toBe(1);
      expect(res.body.kpi.disputesProvenFalse).toBe(1);
      expect(res.body.kpi.currentPeriodInvoiceTotal).toBe(1360);
      // Billing periods and the termination threshold come from the domain,
      // so the admin page never computes them in browser-local time.
      expect(res.body.kpi.currentPeriod).toBe(billingPeriodOf(new Date()));
      expect(res.body.kpi.terminationThreshold).toBe(2);
      expect(res.body.pricing.nextPeriod).toBe(nextBillingPeriod(new Date()));
      // Chain aggregate 0.2 < 25% → no flag, but the worst venue is surfaced.
      expect(res.body.redFlag.above25).toBe(false);
      expect(res.body.redFlag.worstVenue).toMatchObject({
        id: worst.id,
        name: 'Loš lokal',
      });
      expect(res.body.redFlag.worstVenue.noShowRate).toBeCloseTo(0.5, 5);
      expect(res.body.owner).toMatchObject({
        name: 'Pera Perić',
        email: 'gazda@detaljni.test',
      });
      expect(res.body.owner.passwordSetAt).not.toBeNull();
      void owner;
      expect(res.body.venues).toHaveLength(3);
      const worstRow = res.body.venues.find(
        (v: { id: string }) => v.id === worst.id,
      );
      expect(worstRow).toMatchObject({
        name: 'Loš lokal',
        address: 'Adresa 1',
        status: 'ACTIVE',
        soldTotal30d: 2,
        noShowCount30d: 2,
      });
      expect(worstRow.noShowRate30d).toBeCloseTo(0.5, 5);
      expect(worstRow.noShowFlagged).toBe(true);
      expect(
        res.body.venues
          .filter((v: { id: string }) => v.id !== worst.id)
          .every((v: { noShowFlagged: boolean }) => !v.noShowFlagged),
      ).toBe(true);
      // No credential material anywhere in the payload.
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain('passwordHash');
      expect(raw).not.toContain('tokenHash');
    });

    it('detail: chain-level redFlag above25 uses the SAME >25% domain rule; null invoice total when no items', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({ name: 'Crveni lanac' });
      const v = await seedVenue(chain.id);
      await seedOutcomes(v.id, belgradeToday(), [
        'NO_SHOW',
        'NO_SHOW',
        'COLLECTED',
        'COLLECTED',
      ]);

      const res = await authed('get', `/admin/chains/${chain.id}`, admin.token);
      expect(res.status).toBe(200);
      expect(res.body.kpi.noShowRate30d).toBeCloseTo(0.5, 5);
      expect(res.body.redFlag.above25).toBe(true);
      expect(res.body.kpi.currentPeriodInvoiceTotal).toBeNull();
    });

    it('detail: 404 on unknown and on soft-deleted chain', async () => {
      const admin = await seedAdminToken();
      const missing = await authed(
        'get',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff',
        admin.token,
      );
      expect(missing.status).toBe(404);

      const { chain } = await seedChain({});
      await db
        .update(chains)
        .set({ deletedAt: new Date() })
        .where(eq(chains.id, chain.id));
      const deleted = await authed(
        'get',
        `/admin/chains/${chain.id}`,
        admin.token,
      );
      expect(deleted.status).toBe(404);
    });

    // ---- pricing ----

    it('pricing PATCH: upserts the NEXT-period row, audits, and re-PATCH overwrites the same pending row', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({
        bagFee: 80,
        monthlyFeePerVenue: 1200,
      });
      const expectedPeriod = nextBillingPeriod(new Date());

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}/pricing`,
        admin.token,
      ).send({ bagFee: 100, monthlyFeePerVenue: 2000 });
      expect(res.status).toBe(200);
      expect(res.body.current).toMatchObject({
        bagFee: 80,
        monthlyFeePerVenue: 1200,
      });
      expect(res.body.pending).toEqual({
        feeModel: 'FIXED',
        bagFee: 100,
        bagFeePercentBp: null,
        monthlyFeePerVenue: 2000,
        validFromPeriod: expectedPeriod,
      });

      // Same-month re-PATCH overwrites that same pending row (upsert).
      const again = await authed(
        'patch',
        `/admin/chains/${chain.id}/pricing`,
        admin.token,
      ).send({ bagFee: 110, monthlyFeePerVenue: 2100 });
      expect(again.status).toBe(200);
      expect(again.body.pending).toEqual({
        feeModel: 'FIXED',
        bagFee: 110,
        bagFeePercentBp: null,
        monthlyFeePerVenue: 2100,
        validFromPeriod: expectedPeriod,
      });
      const pendingRows = await db
        .select()
        .from(chainPricing)
        .where(
          and(
            eq(chainPricing.chainId, chain.id),
            eq(chainPricing.validFromPeriod, expectedPeriod),
          ),
        );
      expect(pendingRows).toHaveLength(1);
      expect(pendingRows[0]?.bagFee).toBe(110);
      expect(pendingRows[0]?.createdBy).toBe(admin.id);

      // History is newest-first and includes the pending row.
      expect(
        again.body.history.map(
          (h: { validFromPeriod: string }) => h.validFromPeriod,
        ),
      ).toEqual([expectedPeriod, '2026-01']);

      // Audit: one row per PATCH with {old, new, validFromPeriod}.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, chain.id),
            eq(auditEvents.action, 'CHAIN_PRICING_CHANGE'),
          ),
        )
        .orderBy(asc(auditEvents.createdAt));
      expect(audits).toHaveLength(2);
      expect(audits[0]?.actorUserId).toBe(admin.id);
      expect(audits[1]?.payload).toMatchObject({
        new: { bagFee: 110, monthlyFeePerVenue: 2100 },
        validFromPeriod: expectedPeriod,
      });
    });

    it('pricing PATCH: 404 on unknown chain; 400 on non-positive values', async () => {
      const admin = await seedAdminToken();
      const missing = await authed(
        'patch',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff/pricing',
        admin.token,
      ).send({ bagFee: 100, monthlyFeePerVenue: 2000 });
      expect(missing.status).toBe(404);

      const { chain } = await seedChain({});
      const bad = await authed(
        'patch',
        `/admin/chains/${chain.id}/pricing`,
        admin.token,
      ).send({ bagFee: 0, monthlyFeePerVenue: 2000 });
      expect(bad.status).toBe(400);
    });

    it('pricing semantics: a CURRENT-period collection still bills the OLD fee after a PATCH; a NEXT-period collection bills the NEW fee', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({
        bagFee: 80,
        monthlyFeePerVenue: 1200,
        backfillPeriod: '2026-01',
      });
      const venue = await seedVenue(chain.id);
      // Not a trial scenario — mark the venue as already past its trial
      // start so the pending-trial rule (a venue with BOTH
      // trialEndsAt and trialStartedAt null defers to the chain's default
      // trialDays 30 and would wrongly waive the monthly fee assertions
      // below) doesn't interfere with this pricing-resolution test.
      await db
        .update(venues)
        .set({
          trialStartedAt: new Date('2025-12-01T00:00:00Z'),
          // Existed before the July/August periods the test bills.
          createdAt: new Date('2026-01-01T00:00:00Z'),
        })
        .where(eq(venues.id, venue.id));

      // Admin changes prices mid-July → effective 2026-08.
      await chainSvc.updatePricing(
        admin.id,
        chain.id,
        {
          feeModel: 'FIXED',
          bagFee: 100,
          bagFeePercentBp: null,
          monthlyFeePerVenue: 2000,
        },
        JULY_NOW,
      );

      // Collection still in July → OLD fee („od sledeće fakture" proof).
      const julyReservation = await collectBagAt(venue.id, JULY_NOW);
      const julyItem = first(
        await db
          .select()
          .from(billingItems)
          .where(eq(billingItems.reservationId, julyReservation)),
        'july item',
      );
      expect(julyItem.period).toBe('2026-07');
      expect(julyItem.amount).toBe(80);

      // Collection in August → NEW fee.
      const augustReservation = await collectBagAt(venue.id, AUGUST_NOW);
      const augustItem = first(
        await db
          .select()
          .from(billingItems)
          .where(eq(billingItems.reservationId, augustReservation)),
        'august item',
      );
      expect(augustItem.period).toBe('2026-08');
      expect(augustItem.amount).toBe(100);

      // Monthly fee follows the same resolution: July invoice uses the old
      // monthly fee, August the new one.
      await invoiceSvc.generateDraftFor('2026-07');
      await invoiceSvc.generateDraftFor('2026-08');
      const monthly = await db
        .select()
        .from(billingItems)
        .where(
          and(
            eq(billingItems.venueId, venue.id),
            eq(billingItems.type, 'MONTHLY_FEE'),
          ),
        )
        .orderBy(asc(billingItems.period));
      expect(monthly.map((m) => [m.period, m.amount])).toEqual([
        ['2026-07', 1200],
        ['2026-08', 2000],
      ]);

      // reproducibility stays intact: stored item amounts are locked; the
      // per-chain invoice totals equal the recomputed sums.
      for (const period of ['2026-07', '2026-08']) {
        const inv = first(
          await db
            .select()
            .from(invoices)
            .where(
              and(eq(invoices.chainId, chain.id), eq(invoices.period, period)),
            ),
          'invoice',
        );
        const items = await db
          .select()
          .from(billingItems)
          .where(
            and(
              eq(billingItems.venueId, venue.id),
              eq(billingItems.period, period),
            ),
          );
        expect(items.reduce((sum, item) => sum + item.amount, 0)).toBe(
          inv.total,
        );
      }
    });

    it('pricing resolution falls back to the chains columns when no pricing row exists (pre-backfill shape)', async () => {
      const { chain } = await seedChain({
        bagFee: 70,
        monthlyFeePerVenue: 900,
      });
      // Simulate a chain without any chain_pricing rows.
      await db.delete(chainPricing).where(eq(chainPricing.chainId, chain.id));
      const venue = await seedVenue(chain.id);
      const reservationId = await collectBagAt(venue.id, JULY_NOW);
      const item = first(
        await db
          .select()
          .from(billingItems)
          .where(eq(billingItems.reservationId, reservationId)),
        'item',
      );
      expect(item.amount).toBe(70);
    });

    // ---- terminate ----

    // ---- PERCENT fee model ----

    it('create: a PERCENT chain opens a PERCENT pricing row; response/list/detail project the model; legacy column untouched', async () => {
      const admin = await seedAdminToken();
      const created = await authed('post', '/admin/chains', admin.token).send({
        name: 'Procenat lanac',
        pib: '31000011',
        registrationNumber: '21000011',
        feeModel: 'PERCENT',
        bagFeePercentBp: 1500,
        monthlyFeePerVenue: 1200,
        firstOwner: { email: `owner${seq++}@x.test`, name: 'Vlasnik' },
      });
      expect(created.status).toBe(201);
      expect(created.body.chain).toMatchObject({
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
        monthlyFeePerVenue: 1200,
      });
      const chainId: string = created.body.chain.id;

      const rows = await db
        .select()
        .from(chainPricing)
        .where(eq(chainPricing.chainId, chainId));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
      });
      // The legacy chains column keeps its FIXED default.
      const legacy = first(
        await db.select().from(chains).where(eq(chains.id, chainId)),
        'chain',
      );
      expect(legacy.bagFee).toBe(80);

      const detail = await authed(
        'get',
        `/admin/chains/${chainId}`,
        admin.token,
      );
      expect(detail.status).toBe(200);
      expect(detail.body.pricing.current).toMatchObject({
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
      });
      const list = await authed('get', '/admin/chains?q=Procenat', admin.token);
      expect(list.body.items[0]).toMatchObject({
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
      });
    });

    it('create validation: mixed shape, missing bp, bp out of range → 400', async () => {
      const admin = await seedAdminToken();
      const base = {
        name: 'X',
        pib: '31000012',
        registrationNumber: '21000012',
        monthlyFeePerVenue: 1200,
        firstOwner: { email: `owner${seq++}@x.test`, name: 'Vlasnik' },
      };
      for (const body of [
        { ...base, feeModel: 'PERCENT', bagFee: 80, bagFeePercentBp: 1500 },
        { ...base, feeModel: 'PERCENT' },
        { ...base, feeModel: 'PERCENT', bagFeePercentBp: 10001 },
        { ...base, feeModel: 'FIXED' },
      ]) {
        const res = await authed('post', '/admin/chains', admin.token).send(
          body,
        );
        expect(res.status).toBe(400);
      }
    });

    it('pricing PATCH FIXED→PERCENT: pending row for the NEXT period, audit names the model, current month still bills fixed', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({
        bagFee: 80,
        monthlyFeePerVenue: 1200,
        backfillPeriod: '2026-01',
      });
      const venue = await seedVenue(chain.id);

      const res = await chainSvc.updatePricing(
        admin.id,
        chain.id,
        {
          feeModel: 'PERCENT',
          bagFee: null,
          bagFeePercentBp: 1500,
          monthlyFeePerVenue: 1200,
        },
        JULY_NOW,
      );
      expect(res.current).toMatchObject({ feeModel: 'FIXED', bagFee: 80 });
      expect(res.pending).toEqual({
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
        monthlyFeePerVenue: 1200,
        validFromPeriod: '2026-08',
      });

      const audit = first(
        await db
          .select()
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.targetId, chain.id),
              eq(auditEvents.action, 'CHAIN_PRICING_CHANGE'),
            ),
          ),
        'audit',
      );
      expect(audit.payload).toMatchObject({
        old: { feeModel: 'FIXED', bagFee: 80, bagFeePercentBp: null },
        new: { feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: 1500 },
        validFromPeriod: '2026-08',
      });

      // July collection (offer price 400) → still the fixed 80.
      const julyReservation = await collectBagAt(venue.id, JULY_NOW);
      const julyItem = first(
        await db
          .select()
          .from(billingItems)
          .where(eq(billingItems.reservationId, julyReservation)),
        'july item',
      );
      expect(julyItem.amount).toBe(80);
    });

    it('DB CHECK: chain_pricing rejects a mixed / empty fee-model shape', async () => {
      const { chain } = await seedChain({});
      // drizzle wraps the pg error: the CHECK name is on `cause`.
      const checkName = (error: unknown): string =>
        error instanceof Error && error.cause instanceof Error
          ? error.cause.message
          : String(error);
      await expect(
        db.insert(chainPricing).values({
          chainId: chain.id,
          feeModel: 'PERCENT',
          bagFee: 80,
          bagFeePercentBp: 1500,
          monthlyFeePerVenue: 1200,
          validFromPeriod: '2027-01',
        }),
      ).rejects.toSatisfy((e: unknown) =>
        checkName(e).includes('chain_pricing_fee_model_shape'),
      );
      await expect(
        db.insert(chainPricing).values({
          chainId: chain.id,
          feeModel: 'FIXED',
          bagFee: null,
          bagFeePercentBp: null,
          monthlyFeePerVenue: 1200,
          validFromPeriod: '2027-02',
        }),
      ).rejects.toSatisfy((e: unknown) =>
        checkName(e).includes('chain_pricing_fee_model_shape'),
      );
      await expect(
        db.insert(chainPricing).values({
          chainId: chain.id,
          feeModel: 'PERCENT',
          bagFee: null,
          bagFeePercentBp: 10001,
          monthlyFeePerVenue: 1200,
          validFromPeriod: '2027-03',
        }),
      ).rejects.toSatisfy((e: unknown) =>
        checkName(e).includes('chain_pricing_fee_model_shape'),
      );
    });

    it('terminate: chain + ALL non-terminated venues → TERMINATED, per-venue audits + one CHAIN_TERMINATE audit', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      const v1 = await seedVenue(chain.id);
      const v2 = await seedVenue(chain.id, { status: 'SUSPENDED' });
      const already = await seedVenue(chain.id, { status: 'TERMINATED' });

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}/terminate`,
        admin.token,
      ).send({ reason: 'Ugovor raskinut zbog prevare.' });
      expect(res.status).toBe(200);
      expect(res.body.chain.status).toBe('TERMINATED');

      const [chainRow] = await db
        .select({ status: chains.status })
        .from(chains)
        .where(eq(chains.id, chain.id));
      expect(chainRow?.status).toBe('TERMINATED');
      const venueRows = await db
        .select({ id: venues.id, status: venues.status })
        .from(venues)
        .where(eq(venues.chainId, chain.id));
      expect(venueRows.every((v) => v.status === 'TERMINATED')).toBe(true);

      // Per-venue VENUE_TERMINATE audits ONLY for the two that transitioned.
      const venueAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'VENUE_TERMINATE'));
      expect(venueAudits.map((a) => a.targetId).sort()).toEqual(
        [v1.id, v2.id].sort(),
      );

      const chainAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'CHAIN_TERMINATE'));
      expect(chainAudits).toHaveLength(1);
      expect(chainAudits[0]?.targetId).toBe(chain.id);
      expect(chainAudits[0]?.actorUserId).toBe(admin.id);
      const payload = chainAudits[0]?.payload as {
        reason?: string;
        venueIds?: string[];
      };
      expect(payload.reason).toBe('Ugovor raskinut zbog prevare.');
      expect(payload.venueIds?.sort()).toEqual([v1.id, v2.id].sort());
      expect(payload.venueIds).not.toContain(already.id);
    });

    it('terminate is idempotent: a second call succeeds without new audits', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      await seedVenue(chain.id);

      const firstCall = await authed(
        'patch',
        `/admin/chains/${chain.id}/terminate`,
        admin.token,
      ).send({});
      expect(firstCall.status).toBe(200);
      const again = await authed(
        'patch',
        `/admin/chains/${chain.id}/terminate`,
        admin.token,
      ).send({});
      expect(again.status).toBe(200);
      expect(again.body.chain.status).toBe('TERMINATED');

      const chainAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'CHAIN_TERMINATE'));
      expect(chainAudits).toHaveLength(1);
      const venueAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'VENUE_TERMINATE'));
      expect(venueAudits).toHaveLength(1);
    });

    it('terminate: 404 on unknown chain', async () => {
      const admin = await seedAdminToken();
      const res = await authed(
        'patch',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff/terminate',
        admin.token,
      ).send({});
      expect(res.status).toBe(404);
    });

    it('terminate cancels every venue’s active reservations + notifies buyers; counts land in the audits', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      const v1 = await seedVenue(chain.id);
      const v2 = await seedVenue(chain.id);
      const now = Date.now();
      async function seedReserved(venueId: string) {
        const buyer = await seedBuyer();
        const [offer] = await db
          .insert(dailyOffers)
          .values({
            category: 'STANDARD',
            venueId,
            date: belgradeToday(),
            bagCountTotal: 5,
            bagCountRemaining: 4,
            price: 400,
            status: 'PUBLISHED',
            windowStartUtc: new Date(now + 3 * 3600_000),
            windowEndUtc: new Date(now + 4 * 3600_000),
          })
          .returning();
        if (!offer) throw new Error('offer');
        const [reservation] = await db
          .insert(reservations)
          .values({
            dailyOfferId: offer.id,
            venueId,
            buyerId: buyer.id,
            date: belgradeToday(),
            code: String(1000 + seq++).slice(-4),
          })
          .returning();
        if (!reservation) throw new Error('reservation');
        return reservation;
      }
      const r1 = await seedReserved(v1.id);
      const r2 = await seedReserved(v2.id);

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}/terminate`,
        admin.token,
      ).send({ reason: 'Raskid ugovora.' });
      expect(res.status).toBe(200);

      const rows = await db
        .select({ id: reservations.id, status: reservations.status })
        .from(reservations);
      expect(rows.every((row) => row.status === 'CANCELLED_BY_VENUE')).toBe(
        true,
      );

      const pushes = await db
        .select({ subjectId: pushEvents.subjectId })
        .from(pushEvents)
        .where(eq(pushEvents.kind, 'VENUE_CANCELLED'));
      expect(pushes.map((p) => p.subjectId).sort()).toEqual(
        [r1.id, r2.id].sort(),
      );

      // The chain audit sums the per-venue counts; each venue audit has its own.
      const [chainAudit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'CHAIN_TERMINATE'));
      expect(chainAudit?.payload).toMatchObject({
        cancelledReservationCount: 2,
      });
      const venueAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'VENUE_TERMINATE'));
      expect(venueAudits).toHaveLength(2);
      for (const audit of venueAudits) {
        expect(audit.payload).toMatchObject({ cancelledReservationCount: 1 });
      }
    });

    // ---- logo (admin mirrors the owner-side machinery) ----

    function pngHeader(width: number, height: number): Buffer {
      const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const ihdr = Buffer.alloc(25);
      ihdr.writeUInt32BE(13, 0);
      ihdr.write('IHDR', 4, 'ascii');
      ihdr.writeUInt32BE(width, 8);
      ihdr.writeUInt32BE(height, 12);
      ihdr[16] = 8;
      ihdr[17] = 6;
      return Buffer.concat([sig, ihdr]);
    }

    async function uploadAdminLogo(
      adminToken: string,
      chainId: string,
    ): Promise<string> {
      const res = await authed(
        'post',
        `/admin/chains/${chainId}/logo-upload`,
        adminToken,
      ).send({ contentType: 'image/png', ext: 'png' });
      expect(res.status).toBe(201);
      const key = (res.body as { key: string }).key;
      expect(key.startsWith(`chain-logos/${chainId}/`)).toBe(true);
      storage.put(key, pngHeader(400, 400), 'image/png');
      return key;
    }

    it('logo: admin sets, replaces and clears the chain logo — audited, presigned in detail, superseded objects deleted', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});

      const first = await uploadAdminLogo(admin.token, chain.id);
      const set = await authed(
        'patch',
        `/admin/chains/${chain.id}/logo`,
        admin.token,
      ).send({ logoKey: first });
      expect(set.status).toBe(200);
      expect(set.body.logoUrl).toBeTruthy();
      // No storage-key FIELD crosses the API — only the presigned URL (whose
      // path naturally embeds the key, as with any presigned GET).
      expect(Object.keys(set.body)).toEqual(['logoUrl']);

      const detail = await authed(
        'get',
        `/admin/chains/${chain.id}`,
        admin.token,
      );
      expect(detail.status).toBe(200);
      expect(detail.body.chain.logoUrl).toBeTruthy();

      const second = await uploadAdminLogo(admin.token, chain.id);
      const replaced = await authed(
        'patch',
        `/admin/chains/${chain.id}/logo`,
        admin.token,
      ).send({ logoKey: second });
      expect(replaced.status).toBe(200);
      expect(await storage.head(first)).toBeNull();
      expect(await storage.head(second)).not.toBeNull();

      const cleared = await authed(
        'patch',
        `/admin/chains/${chain.id}/logo`,
        admin.token,
      ).send({ logoKey: null });
      expect(cleared.status).toBe(200);
      expect(cleared.body.logoUrl).toBeNull();
      expect(await storage.head(second)).toBeNull();
      const detailAfter = await authed(
        'get',
        `/admin/chains/${chain.id}`,
        admin.token,
      );
      expect(detailAfter.body.chain.logoUrl).toBeNull();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'CHAIN_LOGO_CHANGE'));
      expect(audits).toHaveLength(3);
      expect(audits.every((a) => a.actorUserId === admin.id)).toBe(true);
      expect(audits.every((a) => a.targetId === chain.id)).toBe(true);
    });

    it('logo: foreign-namespace key refused (victim object survives); upload target 404 on unknown chain', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      const { chain: other } = await seedChain({});
      const victimKey = `chain-logos/${other.id}/victim.png`;
      storage.put(victimKey, pngHeader(300, 300), 'image/png');

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}/logo`,
        admin.token,
      ).send({ logoKey: victimKey });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('STORAGE_KEY_NOT_ALLOWED');
      expect(await storage.head(victimKey)).not.toBeNull();

      const missing = await authed(
        'post',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff/logo-upload',
        admin.token,
      ).send({ contentType: 'image/png', ext: 'png' });
      expect(missing.status).toBe(404);

      const missingPatch = await authed(
        'patch',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff/logo',
        admin.token,
      ).send({ logoKey: null });
      expect(missingPatch.status).toBe(404);
    });

    // ---- edit chain ----

    it('update: PATCH :id changes name/pib/reg/contacts/billingEmail; detail reflects every field', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({ name: 'Staro ime', pib: '11122233' });

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send({
        name: 'Novo ime',
        pib: '99988877',
        registrationNumber: '20222022',
        contactEmail: 'kontakt@novi.test',
        contactPhone: '+381 11 234 567',
        billingEmail: 'fakture@novi.test',
      });
      expect(res.status).toBe(200);
      // Controller re-reads detail (like terminate) — the response is the detail.
      expect(res.body.chain).toMatchObject({
        id: chain.id,
        name: 'Novo ime',
        pib: '99988877',
        registrationNumber: '20222022',
        contactEmail: 'kontakt@novi.test',
        contactPhone: '+381 11 234 567',
        billingEmail: 'fakture@novi.test',
      });

      const detail = await authed(
        'get',
        `/admin/chains/${chain.id}`,
        admin.token,
      );
      expect(detail.status).toBe(200);
      expect(detail.body.chain).toMatchObject({
        name: 'Novo ime',
        pib: '99988877',
        registrationNumber: '20222022',
        contactEmail: 'kontakt@novi.test',
        contactPhone: '+381 11 234 567',
        billingEmail: 'fakture@novi.test',
      });
    });

    it('update: nullable contacts/billingEmail can be cleared to null', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      await db
        .update(chains)
        .set({
          contactEmail: 'x@y.test',
          contactPhone: '+381600000000',
          billingEmail: 'z@y.test',
        })
        .where(eq(chains.id, chain.id));

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send({
        name: chain.name,
        pib: chain.pib,
        registrationNumber: chain.registrationNumber,
        contactEmail: null,
        contactPhone: null,
        billingEmail: null,
      });
      expect(res.status).toBe(200);
      expect(res.body.chain.contactEmail).toBeNull();
      expect(res.body.chain.contactPhone).toBeNull();
      expect(res.body.chain.billingEmail).toBeNull();
    });

    it('update validation: bad pib / bad contactPhone / bad billingEmail → 400', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      const base = {
        name: 'Ime',
        pib: '12345678',
        registrationNumber: '20202020',
        contactEmail: null,
        contactPhone: null,
        billingEmail: null,
      };
      const badPib = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send({ ...base, pib: '12' });
      expect(badPib.status).toBe(400);

      const badPhone = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send({ ...base, contactPhone: 'not-a-phone!!!' });
      expect(badPhone.status).toBe(400);

      const badEmail = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send({ ...base, billingEmail: 'nope' });
      expect(badEmail.status).toBe(400);
    });

    it('update: pib conflict with another live chain → 409; own current pib is allowed', async () => {
      const admin = await seedAdminToken();
      const a = await seedChain({ pib: '10000001' });
      const b = await seedChain({ pib: '10000002' });

      const conflict = await authed(
        'patch',
        `/admin/chains/${a.chain.id}`,
        admin.token,
      ).send({
        name: a.chain.name,
        pib: '10000002',
        registrationNumber: a.chain.registrationNumber,
        contactEmail: null,
        contactPhone: null,
        billingEmail: null,
      });
      expect(conflict.status).toBe(409);
      expect(conflict.body.code).toBe('ONBOARDING_PIB_TAKEN');
      void b;

      // Re-PATCHing A to its OWN pib is NOT a self-collision (id <> chainId).
      const self = await authed(
        'patch',
        `/admin/chains/${a.chain.id}`,
        admin.token,
      ).send({
        name: 'Isti PIB',
        pib: '10000001',
        registrationNumber: a.chain.registrationNumber,
        contactEmail: null,
        contactPhone: null,
        billingEmail: null,
      });
      expect(self.status).toBe(200);
      expect(self.body.chain.name).toBe('Isti PIB');
      expect(self.body.chain.pib).toBe('10000001');
    });

    it('update: 404 on unknown/deleted chain', async () => {
      const admin = await seedAdminToken();
      const body = {
        name: 'X',
        pib: '55566677',
        registrationNumber: '20202020',
        contactEmail: null,
        contactPhone: null,
        billingEmail: null,
      };
      const missing = await authed(
        'patch',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff',
        admin.token,
      ).send(body);
      expect(missing.status).toBe(404);

      const { chain } = await seedChain({});
      await db
        .update(chains)
        .set({ deletedAt: new Date() })
        .where(eq(chains.id, chain.id));
      const deleted = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send(body);
      expect(deleted.status).toBe(404);
    });

    it('update: writes a CHAIN_UPDATE audit row for the chain', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({ name: 'Pre izmene' });

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}`,
        admin.token,
      ).send({
        name: 'Posle izmene',
        pib: chain.pib,
        registrationNumber: chain.registrationNumber,
        contactEmail: null,
        contactPhone: null,
        billingEmail: 'racun@izmena.test',
      });
      expect(res.status).toBe(200);

      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, chain.id),
            eq(auditEvents.action, 'CHAIN_UPDATE'),
          ),
        );
      expect(audits).toHaveLength(1);
      expect(audits[0]?.actorUserId).toBe(admin.id);
    });

    it('create: billingEmail persists when set; null when omitted', async () => {
      const admin = await seedAdminToken();

      const withEmail = await authed('post', '/admin/chains', admin.token).send(
        {
          name: 'Sa mejlom',
          pib: '31000001',
          registrationNumber: '21000001',
          bagFee: 80,
          monthlyFeePerVenue: 1200,
          billingEmail: 'fakture@sa.test',
          firstOwner: { email: `owner${seq++}@x.test`, name: 'Vlasnik' },
        },
      );
      expect(withEmail.status).toBe(201);
      const withDetail = await authed(
        'get',
        `/admin/chains/${withEmail.body.chain.id}`,
        admin.token,
      );
      expect(withDetail.body.chain.billingEmail).toBe('fakture@sa.test');

      const without = await authed('post', '/admin/chains', admin.token).send({
        name: 'Bez mejla',
        pib: '31000002',
        registrationNumber: '21000002',
        bagFee: 80,
        monthlyFeePerVenue: 1200,
        firstOwner: { email: `owner${seq++}@x.test`, name: 'Vlasnik' },
      });
      expect(without.status).toBe(201);
      const withoutDetail = await authed(
        'get',
        `/admin/chains/${without.body.chain.id}`,
        admin.token,
      );
      expect(withoutDetail.body.chain.billingEmail).toBeNull();
    });

    // ---- trial ----

    const DAY_MS = 86_400_000;

    it('trial PATCH: updates the chain columns (incl. trialUntil), audits {old, new}, response + detail reflect; existing venues untouched', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      // A live venue with NO trial: the config change must NOT touch it —
      // config affects only FUTURE trial starts.
      const venue = await seedVenue(chain.id);
      const until = new Date(Date.now() + 90 * DAY_MS);

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}/trial`,
        admin.token,
      ).send({
        // No-resurrection: a fixed trialUntil always rides
        // with trialDays 0 — a nonzero day count alongside it is rejected.
        trialDays: 0,
        trialStartMode: 'ACTIVATION',
        trialUntil: until.toISOString(),
      });
      expect(res.status).toBe(200);
      // The controller re-reads the detail (PATCH :id convention).
      expect(res.body.trial).toEqual({
        trialDays: 0,
        trialStartMode: 'ACTIVATION',
        trialUntil: until.toISOString(),
      });

      const [row] = await db
        .select({
          trialDays: chains.trialDays,
          trialStartMode: chains.trialStartMode,
          trialUntil: chains.trialUntil,
        })
        .from(chains)
        .where(eq(chains.id, chain.id));
      expect(row).toEqual({
        trialDays: 0,
        trialStartMode: 'ACTIVATION',
        trialUntil: until,
      });

      const detail = await authed(
        'get',
        `/admin/chains/${chain.id}`,
        admin.token,
      );
      expect(detail.status).toBe(200);
      expect(detail.body.trial).toEqual({
        trialDays: 0,
        trialStartMode: 'ACTIVATION',
        trialUntil: until.toISOString(),
      });

      // Audit: one CHAIN_TRIAL_CHANGE row with the {old, new} payload.
      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, chain.id),
            eq(auditEvents.action, 'CHAIN_TRIAL_CHANGE'),
          ),
        );
      expect(audits).toHaveLength(1);
      expect(audits[0]?.actorUserId).toBe(admin.id);
      expect(audits[0]?.payload).toEqual({
        old: {
          trialDays: 30,
          trialStartMode: 'FIRST_PUBLISH',
          trialUntil: null,
        },
        new: {
          trialDays: 0,
          trialStartMode: 'ACTIVATION',
          trialUntil: until.toISOString(),
        },
      });

      // Without applyToExistingVenues nothing recomputes existing venues.
      const [venueRow] = await db
        .select({ trialEndsAt: venues.trialEndsAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(venueRow?.trialEndsAt).toBeNull();
    });

    it('trial PATCH with applyToExistingVenues: bulk-sets ONLY this chain’s live venues in the same tx; audit carries venueIds', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      const v1 = await seedVenue(chain.id);
      const v2 = await seedVenue(chain.id, { status: 'SUSPENDED' });
      const deleted = await seedVenue(chain.id);
      await db
        .update(venues)
        .set({ deletedAt: new Date() })
        .where(eq(venues.id, deleted.id));
      const other = await seedChain({});
      const otherVenue = await seedVenue(other.chain.id);
      const until = new Date(Date.now() + 120 * DAY_MS);

      const res = await authed(
        'patch',
        `/admin/chains/${chain.id}/trial`,
        admin.token,
      ).send({
        // No-resurrection: a fixed trialUntil rides with
        // trialDays 0.
        trialDays: 0,
        trialStartMode: 'FIRST_PUBLISH',
        trialUntil: until.toISOString(),
        applyToExistingVenues: true,
      });
      expect(res.status).toBe(200);

      const rows = await db
        .select({ id: venues.id, trialEndsAt: venues.trialEndsAt })
        .from(venues);
      const byId = new Map(rows.map((r) => [r.id, r.trialEndsAt]));
      expect(byId.get(v1.id)?.getTime()).toBe(until.getTime());
      expect(byId.get(v2.id)?.getTime()).toBe(until.getTime());
      // Soft-deleted venues and OTHER chains stay untouched.
      expect(byId.get(deleted.id)).toBeNull();
      expect(byId.get(otherVenue.id)).toBeNull();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, chain.id),
            eq(auditEvents.action, 'CHAIN_TRIAL_CHANGE'),
          ),
        );
      expect(audits).toHaveLength(1);
      const payload = audits[0]?.payload as { venueIds?: string[] };
      expect(payload.venueIds?.sort()).toEqual([v1.id, v2.id].sort());
    });

    it('trial PATCH validation: 366/−1 days, unknown mode, applyToExistingVenues without a future date → 400; unknown chain → 404', async () => {
      const admin = await seedAdminToken();
      const { chain } = await seedChain({});
      const base = {
        trialDays: 30,
        trialStartMode: 'FIRST_PUBLISH',
        trialUntil: null,
      };
      for (const body of [
        { ...base, trialDays: 366 },
        { ...base, trialDays: -1 },
        { ...base, trialStartMode: 'SIGNUP' },
        { ...base, applyToExistingVenues: true }, // no date to apply
        {
          ...base,
          // trialDays 0 isolates this case to ONLY the applyToExistingVenues
          // refine — with base's trialDays 30 it would also trip the
          // no-resurrection refine below, for the wrong reason.
          trialDays: 0,
          trialUntil: new Date(Date.now() - DAY_MS).toISOString(),
          applyToExistingVenues: true, // past date would END trials, not grant them
        },
        {
          // No-resurrection: a fixed trialUntil must carry
          // trialDays 0 — a nonzero day count alongside it is rejected so it
          // can never silently resurrect once the fixed date passes.
          ...base,
          trialDays: 30,
          trialUntil: new Date(Date.now() + 90 * DAY_MS).toISOString(),
        },
      ]) {
        const bad = await authed(
          'patch',
          `/admin/chains/${chain.id}/trial`,
          admin.token,
        ).send(body);
        expect(bad.status).toBe(400);
      }

      const missing = await authed(
        'patch',
        '/admin/chains/00000000-0000-7000-8000-0000000000ff/trial',
        admin.token,
      ).send(base);
      expect(missing.status).toBe(404);
    });

    // ---- authz ----

    it('authz: BUYER → 403, CHAIN_OWNER (even for its OWN chain) → 403, no token → 401', async () => {
      const owner = await seedChainOwnerToken();
      const buyerToken = await seedBuyerToken();
      const routes: Array<['get' | 'patch' | 'post', string]> = [
        ['get', '/admin/chains'],
        ['get', `/admin/chains/${owner.chainId}`],
        ['patch', `/admin/chains/${owner.chainId}`],
        ['patch', `/admin/chains/${owner.chainId}/pricing`],
        ['patch', `/admin/chains/${owner.chainId}/trial`],
        ['patch', `/admin/chains/${owner.chainId}/terminate`],
        // The admin logo surface is ADMIN-only — a CHAIN_OWNER manages its
        // logo through /chains/:id/settings, never through /admin.
        ['post', `/admin/chains/${owner.chainId}/logo-upload`],
        ['patch', `/admin/chains/${owner.chainId}/logo`],
      ];
      for (const [method, path] of routes) {
        const ownerRes = await authed(method, path, owner.token).send({
          bagFee: 100,
          monthlyFeePerVenue: 2000,
        });
        expect(ownerRes.status).toBe(403);

        const buyerRes = await authed(method, path, buyerToken).send({
          bagFee: 100,
          monthlyFeePerVenue: 2000,
        });
        expect(buyerRes.status).toBe(403);

        const anonRes = await request(app.getHttpServer())
          [method](path)
          .send({});
        expect(anonRes.status).toBe(401);
      }
    });
  },
);
