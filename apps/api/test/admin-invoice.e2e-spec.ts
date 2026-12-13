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
  reservations,
  users,
  venues,
} from '@so/db/schema';
import { disputeDisplayCode, invoiceNumberYearOf } from '@so/domain';
import { buyerValues } from './fixtures';
import argon2 from 'argon2';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { InvoiceService } from './../src/billing/invoice.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import {
  EMAIL_PROVIDER,
  type EmailMessage,
  type EmailProvider,
} from './../src/infra/email/email.types';
import { ReservationService } from './../src/reservation/reservation.service';

/** Captures every email the app sends (invoice-issued owner mail assertions). */
class CapturingEmail implements EmailProvider {
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<void> {
    this.sent.push(msg);
  }
  reset(): void {
    this.sent = [];
  }
}

describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Admin invoice: issue / mark-paid / list (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;
    let invoiceSvc: InvoiceService;
    let reservationSvc: ReservationService;

    const email = new CapturingEmail();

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
        .useValue(email)
        .compile();
      db = moduleRef.get<DbClient>(DB_CLIENT);
      tokens = moduleRef.get(TokenService);
      invoiceSvc = moduleRef.get(InvoiceService);
      reservationSvc = moduleRef.get(ReservationService);
      app = moduleRef.createNestApplication<NestExpressApplication>({
        bufferLogs: true,
      });
      configureApp(app, validateEnv(process.env));
      await app.init();
    });
    afterAll(async () => app.close());
    beforeEach(async () => {
      email.reset();
      await truncateTestTables(db, [
        'chains',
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
      ]);
    });

    let seq = 0;
    const uniq = (): string => `${seq++}`.padStart(6, '0');

    async function seedAdmin() {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [admin] = await db
        .insert(users)
        .values({
          email: `admin${uniq()}@x.test`,
          passwordHash,
          name: 'Admin',
          role: 'ADMIN',
          chainId: null,
        })
        .returning();
      if (!admin) throw new Error('admin seed failed');
      return {
        id: admin.id,
        token: tokens.signAccess({ sub: admin.id, kind: 'USER' }),
      };
    }

    async function seedBuyerToken() {
      const [b] = await db
        .insert(buyers)
        .values(buyerValues({ phone: `+38160${uniq()}` }))
        .returning();
      if (!b) throw new Error('buyer seed failed');
      return tokens.signAccess({ sub: b.id, kind: 'BUYER' });
    }

    async function seedChainOwnerToken() {
      const pib = `85${uniq()}`;
      const [chain] = await db
        .insert(chains)
        .values({ name: 'ChainX', pib, registrationNumber: pib })
        .returning();
      if (!chain) throw new Error('chain seed failed');
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const [u] = await db
        .insert(users)
        .values({
          chainId: chain.id,
          email: `owner${uniq()}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!u) throw new Error('user seed failed');
      return tokens.signAccess({ sub: u.id, kind: 'USER' });
    }

    /**
     * Seed a chain + venue + invoice directly in the DB (no billing generation).
     * Also books the matching billing items (BAG_FEE 80 + MONTHLY_FEE 1000 =
     * the stored 1080) so the stored total always equals the recompute —
     * the slice-5 issue guard would 409 an inconsistent seed.
     */
    async function seedInvoice(
      status: 'DRAFT' | 'ISSUED' | 'PAID' = 'DRAFT',
      opts: { name?: string; period?: string } = {},
    ) {
      const pib = `86${uniq()}`;
      const period = opts.period ?? '2026-06';
      const [chain] = await db
        .insert(chains)
        .values({
          name: opts.name ?? 'BreadCo',
          pib,
          registrationNumber: pib,
          bagFee: 80,
          monthlyFeePerVenue: 1000,
        })
        .returning();
      if (!chain) throw new Error('chain seed failed');
      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V1',
          type: 'BAKERY',
          address: 'Knez Mihailova 1',
          lat: 44.8,
          lng: 20.4,
          pib,
        })
        .returning();
      if (!venue) throw new Error('venue seed failed');

      await db.insert(billingItems).values([
        { venueId: venue.id, type: 'BAG_FEE', amount: 80, period },
        { venueId: venue.id, type: 'MONTHLY_FEE', amount: 1000, period },
      ]);

      const now = new Date();
      const [inv] = await db
        .insert(invoices)
        .values({
          chainId: chain.id,
          period,
          total: 1080,
          status,
          issuedAt: status !== 'DRAFT' ? now : null,
          paidAt: status === 'PAID' ? now : null,
        })
        .returning();
      if (!inv) throw new Error('invoice seed failed');
      return { chain, venue, invoice: inv };
    }

    // ── Core transition tests ─────────────────────────────────────────────────

    it('PATCH :id/issue: DRAFT → ISSUED (issuedAt set), audit INVOICE_ISSUE', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(invoice.id);
      expect(res.body.status).toBe('ISSUED');
      expect(res.body.issuedAt).toBeTruthy();
      expect(res.body.paidAt).toBeNull();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, invoice.id));
      expect(audits.length).toBe(1);
      expect(audits[0]?.action).toBe('INVOICE_ISSUE');
      expect(audits[0]?.actorUserId).toBe(admin.id);
    });

    it('PATCH :id/issue idempotent: re-issuing ISSUED returns 200 ISSUED (no new audit)', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      // first issue
      const first = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(first.status).toBe(200);
      expect(first.body.status).toBe('ISSUED');

      // second issue — idempotent, no error
      const second = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(second.status).toBe(200);
      expect(second.body.status).toBe('ISSUED');
      // issuedAt is unchanged
      expect(second.body.issuedAt).toBe(first.body.issuedAt);
      // second call is idempotent so audit was written on first only
      const audits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, invoice.id),
            eq(auditEvents.action, 'INVOICE_ISSUE'),
          ),
        );
      expect(audits.length).toBe(1);
    });

    it('PATCH :id/mark-paid: ISSUED → PAID (paidAt set), audit INVOICE_MARK_PAID', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('ISSUED');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/mark-paid`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('PAID');
      expect(res.body.paidAt).toBeTruthy();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, invoice.id));
      expect(audits.length).toBe(1);
      expect(audits[0]?.action).toBe('INVOICE_MARK_PAID');
      expect(audits[0]?.actorUserId).toBe(admin.id);
    });

    it('PATCH :id/mark-paid idempotent: re-marking PAID returns 200 PAID (no new audit)', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('PAID');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/mark-paid`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('PAID');
      // No extra audit row (invoice was already PAID on seed, mark-paid is idempotent no-op)
      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, invoice.id));
      expect(audits.length).toBe(0);
    });

    it('PATCH :id/mark-paid on DRAFT invoice → 409', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/mark-paid`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(409);
    });

    it('PATCH :id/issue on unknown id → 404', async () => {
      const admin = await seedAdmin();
      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/00000000-0000-0000-0000-000000000000/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(404);
    });

    it('PATCH :id/mark-paid on unknown id → 404', async () => {
      const admin = await seedAdmin();
      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/00000000-0000-0000-0000-000000000000/mark-paid`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(404);
    });

    // ── Full flow: issue then mark-paid ───────────────────────────────────────

    it('full flow: issue then mark-paid → PAID, two audit rows', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      const issued = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(issued.status).toBe(200);
      expect(issued.body.status).toBe('ISSUED');

      const paid = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/mark-paid`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(paid.status).toBe(200);
      expect(paid.body.status).toBe('PAID');
      expect(paid.body.paidAt).toBeTruthy();

      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, invoice.id));
      expect(audits.length).toBe(2);
      const actions = audits.map((a) => a.action).sort();
      expect(actions).toEqual(['INVOICE_ISSUE', 'INVOICE_MARK_PAID'].sort());
    });

    // ── List tests ────────────────────────────────────────────────────────────

    it('GET /admin/invoices: enriched envelope — per-row aggregates, sums row, statusCounts', async () => {
      const admin = await seedAdmin();
      const { chain, invoice } = await seedInvoice('DRAFT'); // BAG_FEE 80 + MONTHLY 1000 booked
      // Second venue of the same chain with more items, incl. a negative
      // reversal — the row must aggregate the WHOLE chain+period.
      const pib = `89${uniq()}`;
      const [venue2] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V2',
          type: 'BAKERY',
          address: 'Makedonska 2',
          lat: 44.8,
          lng: 20.5,
          pib,
        })
        .returning();
      if (!venue2) throw new Error('venue2 seed failed');
      await db.insert(billingItems).values([
        { venueId: venue2.id, type: 'BAG_FEE', amount: 80, period: '2026-06' },
        {
          venueId: venue2.id,
          type: 'DISPUTE_CORRECTION',
          amount: 80,
          period: '2026-06',
        },
        {
          venueId: venue2.id,
          type: 'MONTHLY_FEE',
          amount: 1000,
          period: '2026-06',
        },
        {
          venueId: venue2.id,
          type: 'DISPUTE_CORRECTION_REVERSAL',
          amount: -80,
          period: '2026-06',
        },
      ]);
      // Keep the stored total consistent with the items: 80+80+80+1000+1000−80.
      await db
        .update(invoices)
        .set({ total: 2160 })
        .where(eq(invoices.id, invoice.id));

      const res = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(12);
      expect(res.body.items.length).toBe(1);
      const item = res.body.items[0];
      expect(item.id).toBe(invoice.id);
      expect(item.chainId).toBe(chain.id);
      expect(item.chainName).toBe('BreadCo');
      expect(item.venueCount).toBe(2);
      expect(item.bagCount).toBe(3); // 2×BAG_FEE + 1×DISPUTE_CORRECTION
      expect(item.feeSum).toBe(240);
      expect(item.baseSum).toBe(2000);
      expect(item.correctionSum).toBe(-80);
      expect(item.total).toBe(2160);
      expect(item.status).toBe('DRAFT');
      expect(item.dueAt).toBeNull();
      expect(res.body.sums).toEqual({
        bagCount: 3,
        feeSum: 240,
        baseSum: 2000,
        correctionSum: -80,
        totalSum: 2160,
      });
      expect(res.body.statusCounts).toEqual({ DRAFT: 1, ISSUED: 0, PAID: 0 });
    });

    it('GET /admin/invoices?status=DRAFT: filters items; statusCounts keep the other pills', async () => {
      const admin = await seedAdmin();
      await seedInvoice('DRAFT');
      await seedInvoice('ISSUED');

      const res = await request(app.getHttpServer())
        .get('/admin/invoices?status=DRAFT')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items.length).toBe(1);
      expect(res.body.items[0].status).toBe('DRAFT');
      // Pills are scoped to period/chain filters, NEVER to the status filter.
      expect(res.body.statusCounts).toEqual({ DRAFT: 1, ISSUED: 1, PAID: 0 });
      // The sums row follows the FILTERED set (one DRAFT invoice of 1080).
      expect(res.body.sums.totalSum).toBe(1080);
    });

    it('GET /admin/invoices: an OVERDUE invoice counts into `total` but has no pill in statusCounts', async () => {
      const admin = await seedAdmin();
      await seedInvoice('DRAFT');
      const { invoice: overdueInv } = await seedInvoice('ISSUED', {
        name: 'LateCo',
      });
      await db
        .update(invoices)
        .set({ status: 'OVERDUE' })
        .where(eq(invoices.id, overdueInv.id));

      const res = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      // The envelope total is the WHOLE scope — the client's „Sve" pill.
      expect(res.body.total).toBe(2);
      expect(res.body.items.length).toBe(2);
      // statusCounts stays the three pills; OVERDUE is deliberately absent.
      expect(res.body.statusCounts).toEqual({ DRAFT: 1, ISSUED: 0, PAID: 0 });
    });

    it('GET /admin/invoices?period=… and ?chainId=…: narrow the set', async () => {
      const admin = await seedAdmin();
      await seedInvoice('DRAFT'); // period 2026-06
      const { chain: mayChain } = await seedInvoice('DRAFT', {
        name: 'OtherCo',
        period: '2026-05',
      });

      const byPeriod = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06')
        .set('authorization', `Bearer ${admin.token}`);
      expect(byPeriod.status).toBe(200);
      expect(byPeriod.body.total).toBe(1);
      expect(byPeriod.body.items[0].period).toBe('2026-06');

      const byChain = await request(app.getHttpServer())
        .get(`/admin/invoices?chainId=${mayChain.id}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(byChain.status).toBe(200);
      expect(byChain.body.total).toBe(1);
      expect(byChain.body.items[0].chainId).toBe(mayChain.id);
      expect(byChain.body.items[0].period).toBe('2026-05');
    });

    it('GET /admin/invoices?period=jun-2026 (malformed) → 400', async () => {
      const admin = await seedAdmin();
      const res = await request(app.getHttpServer())
        .get('/admin/invoices?period=jun-2026')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(400);
    });

    it('GET /admin/invoices pagination: pageSize slices, total counts the filtered set', async () => {
      const admin = await seedAdmin();
      await seedInvoice('DRAFT', { name: 'AlphaCo' });
      await seedInvoice('DRAFT', { name: 'BetaCo' });
      await seedInvoice('DRAFT', { name: 'GammaCo' });

      const page1 = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06&page=1&pageSize=2')
        .set('authorization', `Bearer ${admin.token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.total).toBe(3);
      expect(page1.body.items.length).toBe(2);
      expect(page1.body.pageSize).toBe(2);

      const page2 = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06&page=2&pageSize=2')
        .set('authorization', `Bearer ${admin.token}`);
      expect(page2.status).toBe(200);
      expect(page2.body.total).toBe(3);
      expect(page2.body.items.length).toBe(1);
      // No overlap between the pages.
      const ids = new Set(
        [...page1.body.items, ...page2.body.items].map(
          (i: { id: string }) => i.id,
        ),
      );
      expect(ids.size).toBe(3);
      // The sums row is identical on both pages (whole filtered set).
      expect(page2.body.sums).toEqual(page1.body.sums);
    });

    it('dueAt: null while DRAFT, issuedAt + 15 days once issued (server data)', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      const issued = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(issued.status).toBe(200);

      const res = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      const item = res.body.items[0];
      expect(item.issuedAt).toBeTruthy();
      expect(new Date(item.dueAt).getTime()).toBe(
        new Date(item.issuedAt).getTime() + 15 * 86_400_000,
      );
    });

    // ── Statement: chain-scoped projection + control ──────────

    /**
     * Extend a seeded invoice with a second venue carrying a dispute-linked
     * reversal (reservation + dispute rows seeded directly — the real dispute
     * flow is exercised in the reproducibility test below) and an orphan
     * reversal with no reservation link. Stored total is set consistent.
     */
    async function seedStatementFixture() {
      const seeded = await seedInvoice('DRAFT'); // V1: BAG_FEE 80 + MONTHLY 1000
      const { chain, invoice } = seeded;
      const pib = `90${uniq()}`;
      const [venue2] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'V2',
          type: 'BAKERY',
          address: 'Makedonska 2',
          lat: 44.8,
          lng: 20.5,
          pib,
        })
        .returning();
      if (!venue2) throw new Error('venue2 seed failed');

      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: `+38160${uniq()}` }))
        .returning();
      if (!buyer) throw new Error('buyer seed failed');
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue2.id,
          date: '2026-06-20',
          bagCountTotal: 1,
          bagCountRemaining: 0,
          price: 400,
          windowStartUtc: new Date('2026-06-20T17:30:00Z'),
          windowEndUtc: new Date('2026-06-20T20:00:00Z'),
        })
        .returning();
      if (!offer) throw new Error('offer seed failed');
      const [reservation] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId: venue2.id,
          buyerId: buyer.id,
          date: '2026-06-20',
          code: '7C21',
          status: 'NO_SHOW',
        })
        .returning();
      if (!reservation) throw new Error('reservation seed failed');
      const [dispute] = await db
        .insert(disputes)
        .values({
          reservationId: reservation.id,
          status: 'RESOLVED_VENUE',
          resolvedBy: 'admin',
          resolvedAt: new Date('2026-06-21T10:00:00Z'),
        })
        .returning();
      if (!dispute) throw new Error('dispute seed failed');

      await db.insert(billingItems).values([
        // V2 books one bag through a buyer-win dispute…
        {
          venueId: venue2.id,
          reservationId: reservation.id,
          type: 'DISPUTE_CORRECTION',
          amount: 80,
          period: '2026-06',
        },
        {
          venueId: venue2.id,
          type: 'MONTHLY_FEE',
          amount: 1000,
          period: '2026-06',
        },
        // …which an override then reverses — the linked reversal renders a
        // CORRECTION line labelled DISPUTE with the SP- code…
        {
          venueId: venue2.id,
          reservationId: reservation.id,
          type: 'DISPUTE_CORRECTION_REVERSAL',
          amount: -80,
          period: '2026-06',
        },
        // …an orphan reversal (reservation link gone) renders label OTHER…
        {
          venueId: venue2.id,
          reservationId: null,
          type: 'DISPUTE_CORRECTION_REVERSAL',
          amount: -80,
          period: '2026-06',
        },
        // …plus one more BAG_FEE so the V2 BAGS row groups two items.
        { venueId: venue2.id, type: 'BAG_FEE', amount: 80, period: '2026-06' },
      ]);

      // 80+1000 (V1) + 80+1000-80+80-80 (V2) = 2080
      await db
        .update(invoices)
        .set({ total: 2080 })
        .where(eq(invoices.id, invoice.id));
      return { ...seeded, venue2, reservation, dispute };
    }

    it('GET :id/statement: grouped BAGS/MONTHLY/CORRECTION lines + matching control', async () => {
      const admin = await seedAdmin();
      const { chain, venue, venue2, reservation, dispute, invoice } =
        await seedStatementFixture();

      const res = await request(app.getHttpServer())
        .get(`/admin/invoices/${invoice.id}/statement`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);

      expect(res.body.invoice.id).toBe(invoice.id);
      expect(res.body.invoice.total).toBe(2080);
      expect(res.body.invoice.bagCount).toBe(3); // 2×BAG_FEE + 1×DISPUTE_CORRECTION
      expect(res.body.invoice.correctionSum).toBe(-160);
      expect(res.body.chain).toEqual({
        id: chain.id,
        name: 'BreadCo',
        pib: chain.pib,
        registrationNumber: chain.registrationNumber,
        venueCount: 2,
      });

      const lines: Array<Record<string, unknown>> = res.body.lines;
      const bags = lines.filter((l) => l.kind === 'BAGS');
      expect(bags).toEqual(
        expect.arrayContaining([
          {
            kind: 'BAGS',
            venueId: venue.id,
            venueName: 'V1',
            count: 1,
            unitFee: 80,
            amount: 80,
            feeModel: 'FIXED',
            percentBp: null,
          },
          {
            kind: 'BAGS',
            venueId: venue2.id,
            venueName: 'V2',
            count: 2,
            unitFee: 80,
            amount: 160,
            feeModel: 'FIXED',
            percentBp: null,
          },
        ]),
      );
      expect(bags.length).toBe(2);

      const monthly = lines.filter((l) => l.kind === 'MONTHLY');
      expect(monthly).toEqual([
        { kind: 'MONTHLY', venueCount: 2, unitFee: 1000, amount: 2000 },
      ]);

      const corrections = lines.filter((l) => l.kind === 'CORRECTION');
      expect(corrections).toEqual(
        expect.arrayContaining([
          {
            kind: 'CORRECTION',
            amount: -80,
            reservationCode: reservation.code,
            disputeCode: disputeDisplayCode(dispute.id),
            label: 'DISPUTE',
          },
          {
            kind: 'CORRECTION',
            amount: -80,
            reservationCode: null,
            disputeCode: null,
            label: 'OTHER',
          },
        ]),
      );
      expect(corrections.length).toBe(2);

      expect(res.body.control.stored).toBe(2080);
      expect(res.body.control.recomputed).toBe(2080);
      expect(res.body.control.matches).toBe(true);
      expect(res.body.control.computedAt).toBeTruthy();
    });

    it('a PERCENT chain statement carries feeModel + percentBp on the BAGS line; total = sum(items)', async () => {
      const admin = await seedAdmin();
      const { chain, venue, invoice } = await seedInvoice('DRAFT'); // BAG_FEE 80 + MONTHLY 1000
      // The invoice period is 2026-06 — a PERCENT row effective from before it.
      await db.insert(chainPricing).values({
        chainId: chain.id,
        feeModel: 'PERCENT',
        bagFee: null,
        bagFeePercentBp: 1500,
        monthlyFeePerVenue: 1000,
        validFromPeriod: '2026-01',
      });
      // Two more bags at 15 % of 450/449 → 68 + 67; the group is not integral.
      await db.insert(billingItems).values([
        { venueId: venue.id, type: 'BAG_FEE', amount: 68, period: '2026-06' },
        { venueId: venue.id, type: 'BAG_FEE', amount: 67, period: '2026-06' },
      ]);
      await db
        .update(invoices)
        .set({ total: 80 + 68 + 67 + 1000 })
        .where(eq(invoices.id, invoice.id));

      const res = await request(app.getHttpServer())
        .get(`/admin/invoices/${invoice.id}/statement`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      const bags = (res.body.lines as Array<Record<string, unknown>>).filter(
        (l) => l.kind === 'BAGS',
      );
      expect(bags).toEqual([
        {
          kind: 'BAGS',
          venueId: venue.id,
          venueName: 'V1',
          count: 3,
          unitFee: null,
          amount: 215,
          feeModel: 'PERCENT',
          percentBp: 1500,
        },
      ]);
      expect(res.body.control.recomputed).toBe(1215);
      expect(res.body.control.matches).toBe(true);
    });

    /** One NO_SHOW reservation + a dispute in `status` on the given venue. */
    async function seedDisputeOn(
      venueId: string,
      status: 'OPEN' | 'RESOLVED_VENUE',
      deleted = false,
    ) {
      const [buyer] = await db
        .insert(buyers)
        .values(buyerValues({ phone: `+38160${uniq()}` }))
        .returning();
      if (!buyer) throw new Error('buyer seed failed');
      // One offer per venue/day/category (unique index) — a distinct day per
      // seeded dispute keeps several disputes on one venue from colliding.
      const day = `2026-06-${String(1 + (seq % 28)).padStart(2, '0')}`;
      const [offer] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date: day,
          bagCountTotal: 1,
          bagCountRemaining: 0,
          price: 400,
          windowStartUtc: new Date(`${day}T17:30:00Z`),
          windowEndUtc: new Date(`${day}T20:00:00Z`),
        })
        .returning();
      if (!offer) throw new Error('offer seed failed');
      const [reservation] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId,
          buyerId: buyer.id,
          date: day,
          code: uniq().slice(-4),
          status: 'NO_SHOW',
        })
        .returning();
      if (!reservation) throw new Error('reservation seed failed');
      await db.insert(disputes).values({
        reservationId: reservation.id,
        status,
        ...(deleted ? { deletedAt: new Date() } : {}),
      });
    }

    it('openDisputeCount counts the chain OPEN disputes (list row + statement.invoice); other chains, resolved and deleted ones excluded', async () => {
      const admin = await seedAdmin();
      const a = await seedInvoice('DRAFT', { name: 'A' });
      const b = await seedInvoice('DRAFT', { name: 'B' });
      // Chain A: 1 OPEN + 1 RESOLVED_VENUE + 1 soft-deleted OPEN → 1.
      await seedDisputeOn(a.venue.id, 'OPEN');
      await seedDisputeOn(a.venue.id, 'RESOLVED_VENUE');
      await seedDisputeOn(a.venue.id, 'OPEN', true);
      // Chain B: 2 OPEN → 2 (must not bleed into A).
      await seedDisputeOn(b.venue.id, 'OPEN');
      await seedDisputeOn(b.venue.id, 'OPEN');

      const list = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06')
        .set('authorization', `Bearer ${admin.token}`);
      expect(list.status).toBe(200);
      const items: Array<{ id: string; openDisputeCount: number }> =
        list.body.items;
      expect(items.find((i) => i.id === a.invoice.id)?.openDisputeCount).toBe(
        1,
      );
      expect(items.find((i) => i.id === b.invoice.id)?.openDisputeCount).toBe(
        2,
      );

      const statement = await request(app.getHttpServer())
        .get(`/admin/invoices/${a.invoice.id}/statement`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(statement.status).toBe(200);
      expect(statement.body.invoice.openDisputeCount).toBe(1);

      // Control: no disputes at all → 0, never null/undefined.
      const c = await seedInvoice('DRAFT', { name: 'C' });
      const clean = await request(app.getHttpServer())
        .get(`/admin/invoices/${c.invoice.id}/statement`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(clean.body.invoice.openDisputeCount).toBe(0);
    });

    it('GET :id/statement: a tampered stored total surfaces control.matches=false', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');
      await db
        .update(invoices)
        .set({ total: 9999 })
        .where(eq(invoices.id, invoice.id));

      const res = await request(app.getHttpServer())
        .get(`/admin/invoices/${invoice.id}/statement`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.control.stored).toBe(9999);
      expect(res.body.control.recomputed).toBe(1080);
      expect(res.body.control.matches).toBe(false);
    });

    it('GET :id/statement: unknown and soft-deleted ids → 404', async () => {
      const admin = await seedAdmin();
      expect(
        (
          await request(app.getHttpServer())
            .get(
              '/admin/invoices/00000000-0000-0000-0000-000000000000/statement',
            )
            .set('authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(404);

      const { invoice } = await seedInvoice('DRAFT');
      await db
        .update(invoices)
        .set({ deletedAt: new Date() })
        .where(eq(invoices.id, invoice.id));
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/invoices/${invoice.id}/statement`)
            .set('authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(404);
    });

    // ── Issue guard + recompute + owner mail ─────────────────────

    /** A live CHAIN_OWNER for `chainId` — the invoice-issued mail recipient. */
    async function seedOwnerFor(chainId: string) {
      const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
      const ownerEmail = `owner${uniq()}@x.test`;
      const [owner] = await db
        .insert(users)
        .values({
          chainId,
          email: ownerEmail,
          passwordHash,
          name: 'Owner',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!owner) throw new Error('owner seed failed');
      return { id: owner.id, email: ownerEmail };
    }

    it('PATCH :id/issue guard: tampered total → 409 INVOICE_TOTAL_MISMATCH, stays DRAFT, no audit/mail', async () => {
      const admin = await seedAdmin();
      const { chain, invoice } = await seedInvoice('DRAFT');
      await seedOwnerFor(chain.id);
      await db
        .update(invoices)
        .set({ total: 5000 })
        .where(eq(invoices.id, invoice.id));

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INVOICE_TOTAL_MISMATCH');

      const [row] = await db
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoice.id));
      expect(row?.status).toBe('DRAFT');
      // The guard never silently rewrites the stored total — that is the
      // explicit recompute endpoint's job.
      expect(row?.total).toBe(5000);
      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, invoice.id));
      expect(audits.length).toBe(0);
      expect(email.sent.length).toBe(0);
    });

    it('PATCH :id/recompute: DRAFT tampered → total corrected + audit {before, after}; then issue succeeds + owner mail', async () => {
      const admin = await seedAdmin();
      const { chain, invoice } = await seedInvoice('DRAFT');
      const owner = await seedOwnerFor(chain.id);
      await db
        .update(invoices)
        .set({ total: 5000 })
        .where(eq(invoices.id, invoice.id));

      const rec = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/recompute`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(rec.status).toBe(200);
      expect(rec.body.total).toBe(1080);
      expect(rec.body.status).toBe('DRAFT');
      // The recompute returns the ENRICHED item (list row shape).
      expect(rec.body.chainName).toBe('BreadCo');
      expect(rec.body.bagCount).toBe(1);

      const recomputeAudits = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, invoice.id),
            eq(auditEvents.action, 'INVOICE_RECOMPUTE'),
          ),
        );
      expect(recomputeAudits.length).toBe(1);
      expect(recomputeAudits[0]?.actorUserId).toBe(admin.id);
      expect(recomputeAudits[0]?.payload).toEqual({
        before: 5000,
        after: 1080,
      });

      // The corrected DRAFT now passes the issue guard…
      const issued = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(issued.status).toBe(200);
      expect(issued.body.status).toBe('ISSUED');

      // …and the chain owner gets the sr notification (period · total · rok).
      // Amount is locale-grouped by the shared template renderer (1.080).
      expect(email.sent.length).toBe(1);
      const msg = email.sent[0];
      expect(msg?.to).toBe(owner.email);
      expect(msg?.text).toContain('1.080 RSD');
      expect(msg?.text).toContain('jun 2026');
      expect(msg?.text).toContain('Rok plaćanja');

      // Idempotent re-issue: no transition → no second mail.
      const again = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(again.status).toBe(200);
      expect(email.sent.length).toBe(1);
    });

    it('PATCH :id/recompute on ISSUED → 409 INVOICE_NOT_DRAFT', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('ISSUED');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/recompute`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INVOICE_NOT_DRAFT');
    });

    it('PATCH :id/recompute unchanged total → 200, no audit (idempotent)', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/recompute`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1080);
      const audits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, invoice.id));
      expect(audits.length).toBe(0);
    });

    it('PATCH :id/recompute unknown id → 404', async () => {
      const admin = await seedAdmin();
      const res = await request(app.getHttpServer())
        .patch('/admin/invoices/00000000-0000-0000-0000-000000000000/recompute')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(404);
    });

    it('PATCH :id/issue without a chain owner: still issues (mail skipped, never a failure)', async () => {
      const admin = await seedAdmin();
      const { invoice } = await seedInvoice('DRAFT');

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ISSUED');
      expect(email.sent.length).toBe(0);
    });

    it('issue mail recipient: chain billingEmail wins over the owner email', async () => {
      const admin = await seedAdmin();
      const { chain, invoice } = await seedInvoice('DRAFT');
      const owner = await seedOwnerFor(chain.id);
      await db
        .update(chains)
        .set({ billingEmail: 'fakture@lanac.test' })
        .where(eq(chains.id, chain.id));

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(email.sent.length).toBe(1);
      expect(email.sent[0]?.to).toBe('fakture@lanac.test');
      expect(email.sent[0]?.to).not.toBe(owner.email);
    });

    it('issue mail recipient: falls back to the first CHAIN_OWNER email when no billingEmail', async () => {
      const admin = await seedAdmin();
      const { chain, invoice } = await seedInvoice('DRAFT');
      const owner = await seedOwnerFor(chain.id);

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(email.sent.length).toBe(1);
      expect(email.sent[0]?.to).toBe(owner.email);
    });

    // ── reproducibility via the admin path ─────────────────────────────────
    //
    // Seeds a chain+venue with:
    //   - one BAG_FEE billing item (from a collected bag)
    //   - one DISPUTE_CORRECTION billing item (from a buyer-win dispute)
    // Then generates a DRAFT invoice via generateDraftFor (includes the MONTHLY_FEE),
    // issues it via the admin endpoint, and asserts:
    //   invoice.total === sum(billingItems for chain+period)
    //
    it('reproducibility: invoice total == sum(billingItems) including DISPUTE_CORRECTION', async () => {
      const admin = await seedAdmin();
      const BAG_FEE = 80;
      const MONTHLY_FEE = 1000;
      const PERIOD = '2026-06';
      // Use a collect time that is inside the pickup window defined below.
      const COLLECT_AT = new Date('2026-06-14T18:00:00Z');

      const pib = `88${uniq()}`;
      const [chain] = await db
        .insert(chains)
        .values({
          name: 'ReproChain',
          pib,
          registrationNumber: pib,
          bagFee: BAG_FEE,
          monthlyFeePerVenue: MONTHLY_FEE,
          // Not a trial scenario — the venue below never gets its trial
          // markers set, which would otherwise read as "pending" and wrongly
          // waive its MONTHLY_FEE.
          trialDays: 0,
        })
        .returning();
      if (!chain) throw new Error('chain seed failed');

      const [venue] = await db
        .insert(venues)
        .values({
          chainId: chain.id,
          name: 'ReproVenue',
          type: 'BAKERY',
          address: 'Addr',
          lat: 44,
          lng: 20,
          pib,
          // Exists well before the 2026 periods this suite bills.
          createdAt: new Date('2026-01-01T00:00:00Z'),
        })
        .returning();
      if (!venue) throw new Error('venue seed failed');

      // Seed a buyer for each reservation
      async function seedBuyer() {
        const [b] = await db
          .insert(buyers)
          .values(buyerValues({ phone: `+38160${uniq()}` }))
          .returning();
        if (!b) throw new Error('buyer seed failed');
        return b.id;
      }

      // One collected bag → BAG_FEE
      const buyerId1 = await seedBuyer();
      const [offer1] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: '2026-06-14',
          bagCountTotal: 1,
          bagCountRemaining: 0,
          price: 400,
          // Window: 17:30–20:00 UTC on June 14; COLLECT_AT (18:00 UTC) is inside.
          windowStartUtc: new Date('2026-06-14T17:30:00Z'),
          windowEndUtc: new Date('2026-06-14T20:00:00Z'),
        })
        .returning();
      if (!offer1) throw new Error('offer1 seed failed');
      const [res1] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer1.id,
          venueId: venue.id,
          buyerId: buyerId1,
          date: '2026-06-14',
          code: uniq().slice(-4),
        })
        .returning();
      if (!res1) throw new Error('res1 seed failed');
      await reservationSvc.apply(
        res1.id,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        COLLECT_AT,
      );

      // One no-show then buyer-win dispute → DISPUTE_CORRECTION (no BAG_FEE)
      const buyerId2 = await seedBuyer();
      const [offer2] = await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId: venue.id,
          date: '2026-06-15',
          bagCountTotal: 1,
          bagCountRemaining: 0,
          price: 400,
          windowStartUtc: new Date('2026-06-15T17:30:00Z'),
          windowEndUtc: new Date('2026-06-15T20:00:00Z'),
        })
        .returning();
      if (!offer2) throw new Error('offer2 seed failed');
      const [res2] = await db
        .insert(reservations)
        .values({
          dailyOfferId: offer2.id,
          venueId: venue.id,
          buyerId: buyerId2,
          date: '2026-06-15',
          code: uniq().slice(-4),
        })
        .returning();
      if (!res2) throw new Error('res2 seed failed');
      await reservationSvc.apply(
        res2.id,
        { type: 'VENUE_NO_SHOW' },
        new Date('2026-06-15T18:00:00Z'),
      );
      await reservationSvc.apply(
        res2.id,
        {
          type: 'DISPUTE_RESOLVE_BUYER',
          disputeOpenedAt: new Date('2026-06-15T19:00:00Z'),
        },
        new Date('2026-06-15T19:05:00Z'),
      );

      // Generate draft invoice (adds MONTHLY_FEE + sums all items → 80 + 80 + 1000 = 1160)
      await invoiceSvc.generateDraftFor(PERIOD);

      const [inv] = await db
        .select()
        .from(invoices)
        .where(eq(invoices.chainId, chain.id));
      if (!inv) throw new Error('invoice not found after generation');

      // Assert reproducibility: invoice.total === sum(billingItems for chain+period)
      const items = await db
        .select()
        .from(billingItems)
        .where(
          and(
            eq(billingItems.venueId, venue.id),
            eq(billingItems.period, PERIOD),
          ),
        );
      const computedTotal = items.reduce((s, r) => s + r.amount, 0);
      expect(inv.total).toBe(computedTotal);
      // 1 BAG_FEE (80) + 1 DISPUTE_CORRECTION (80) + 1 MONTHLY_FEE (1000) = 1160
      expect(inv.total).toBe(1160);
      expect(items.some((i) => i.type === 'DISPUTE_CORRECTION')).toBe(true);
      expect(items.some((i) => i.type === 'BAG_FEE')).toBe(true);
      expect(items.some((i) => i.type === 'MONTHLY_FEE')).toBe(true);

      // Issue via the admin endpoint and verify total is preserved
      const issueRes = await request(app.getHttpServer())
        .patch(`/admin/invoices/${inv.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(issueRes.status).toBe(200);
      expect(issueRes.body.status).toBe('ISSUED');
      expect(issueRes.body.total).toBe(1160);
    });

    // ── Live current-period projection ──────────────────────────

    /** A chain with explicit legacy pricing columns; NO invoice rows seeded. */
    async function seedProjectionChain(
      name: string,
      monthlyFeePerVenue = 1000,
    ) {
      const pib = `91${uniq()}`;
      const [chain] = await db
        .insert(chains)
        .values({
          name,
          pib,
          registrationNumber: pib,
          bagFee: 80,
          monthlyFeePerVenue,
          // These projection tests are about billable-set mechanics
          // (suspended/deactivated/pricing), not trials — take the chain's
          // default trial out of the equation so a venue seeded without
          // explicit trial markers (both null → otherwise "pending") stays
          // billable.
          trialDays: 0,
        })
        .returning();
      if (!chain) throw new Error('chain seed failed');
      return chain;
    }

    async function seedVenueFor(
      chainId: string,
      opts: {
        status?: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED';
        deactivated?: boolean;
      } = {},
    ) {
      const pib = `92${uniq()}`;
      const [venue] = await db
        .insert(venues)
        .values({
          chainId,
          name: `V-${pib}`,
          type: 'BAKERY',
          address: 'Adresa 1',
          lat: 44.8,
          lng: 20.4,
          pib,
          status: opts.status ?? 'ACTIVE',
          deactivated: opts.deactivated ?? false,
          // Exists well before the 2026 periods this suite bills.
          createdAt: new Date('2026-01-01T00:00:00Z'),
        })
        .returning();
      if (!venue) throw new Error('venue seed failed');
      return venue;
    }

    it('GET projection: exact per-chain sums — booked items + billable base; nothing written', async () => {
      const admin = await seedAdmin();
      const PERIOD = '2026-07';

      // Chain A: one billable ACTIVE venue with booked items + one ONBOARDING
      // venue with no activity (non-billable) — base counts exactly ONE fee.
      const chainA = await seedProjectionChain('AlfaCo', 1000);
      const a1 = await seedVenueFor(chainA.id, { status: 'ACTIVE' });
      await seedVenueFor(chainA.id, { status: 'ONBOARDING' });
      await db.insert(billingItems).values([
        { venueId: a1.id, type: 'BAG_FEE', amount: 80, period: PERIOD },
        { venueId: a1.id, type: 'BAG_FEE', amount: 80, period: PERIOD },
        {
          venueId: a1.id,
          type: 'DISPUTE_CORRECTION',
          amount: 80,
          period: PERIOD,
        },
        {
          venueId: a1.id,
          type: 'DISPUTE_CORRECTION_REVERSAL',
          amount: -80,
          period: PERIOD,
        },
      ]);

      // Chain B: one billable venue, nothing booked yet — base-only row.
      const chainB = await seedProjectionChain('BetaCo', 500);
      await seedVenueFor(chainB.id, { status: 'ACTIVE' });

      // Chain C: only a deactivated venue with no activity — excluded entirely.
      const chainC = await seedProjectionChain('GamaCo');
      await seedVenueFor(chainC.id, { status: 'ACTIVE', deactivated: true });

      // Chain D: soft-deleted chain with a live ACTIVE venue — excluded.
      const chainD = await seedProjectionChain('DeltaCo');
      await seedVenueFor(chainD.id, { status: 'ACTIVE' });
      await db
        .update(chains)
        .set({ deletedAt: new Date() })
        .where(eq(chains.id, chainD.id));

      const res = await request(app.getHttpServer())
        .get(`/admin/invoices/projection?period=${PERIOD}`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.period).toBe(PERIOD);
      expect(res.body.computedAt).toBeTruthy();
      expect(res.body.items).toEqual([
        {
          chainId: chainA.id,
          chainName: 'AlfaCo',
          venueCount: 1,
          bagCount: 3, // 2×BAG_FEE + 1×DISPUTE_CORRECTION
          feeSum: 240,
          projectedBaseSum: 1000,
          correctionSum: -80,
          projectedTotal: 1160,
        },
        {
          chainId: chainB.id,
          chainName: 'BetaCo',
          venueCount: 1,
          bagCount: 0,
          feeSum: 0,
          projectedBaseSum: 500,
          correctionSum: 0,
          projectedTotal: 500,
        },
      ]);
      expect(res.body.sums).toEqual({
        bagCount: 3,
        feeSum: 240,
        projectedBaseSum: 1500,
        correctionSum: -80,
        projectedTotal: 1660,
      });

      // A projection is a pure read: no invoice, no MONTHLY_FEE item booked.
      expect((await db.select().from(invoices)).length).toBe(0);
      const monthly = await db
        .select()
        .from(billingItems)
        .where(eq(billingItems.type, 'MONTHLY_FEE'));
      expect(monthly.length).toBe(0);
    });

    it('GET projection: a suspended venue WITH activity still projects the monthly fee', async () => {
      const admin = await seedAdmin();
      const chain = await seedProjectionChain('SuspendCo', 1000);
      const venue = await seedVenueFor(chain.id, { status: 'SUSPENDED' });
      await db
        .insert(billingItems)
        .values([
          { venueId: venue.id, type: 'BAG_FEE', amount: 80, period: '2026-07' },
        ]);

      const res = await request(app.getHttpServer())
        .get('/admin/invoices/projection?period=2026-07')
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([
        {
          chainId: chain.id,
          chainName: 'SuspendCo',
          venueCount: 1,
          bagCount: 1,
          feeSum: 80,
          projectedBaseSum: 1000,
          correctionSum: 0,
          projectedTotal: 1080,
        },
      ]);
    });

    it('GET projection: a pending next-period pricing row never leaks into the current period', async () => {
      const admin = await seedAdmin();
      const chain = await seedProjectionChain('PriceCo', 1000);
      await seedVenueFor(chain.id, { status: 'ACTIVE' });
      // Effective-dated raise from August — July must still project 1000.
      await db.insert(chainPricing).values({
        chainId: chain.id,
        bagFee: 120,
        monthlyFeePerVenue: 2000,
        validFromPeriod: '2026-08',
      });

      const july = await request(app.getHttpServer())
        .get('/admin/invoices/projection?period=2026-07')
        .set('authorization', `Bearer ${admin.token}`);
      expect(july.status).toBe(200);
      expect(july.body.items[0].projectedBaseSum).toBe(1000);
      expect(july.body.items[0].projectedTotal).toBe(1000);

      // …while August already projects the pending fee.
      const august = await request(app.getHttpServer())
        .get('/admin/invoices/projection?period=2026-08')
        .set('authorization', `Bearer ${admin.token}`);
      expect(august.status).toBe(200);
      expect(august.body.items[0].projectedBaseSum).toBe(2000);
    });

    it('GET projection: malformed or missing period → 400', async () => {
      const admin = await seedAdmin();
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices/projection?period=jul-2026')
            .set('authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(400);
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices/projection')
            .set('authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(400);
    });

    it('GET projection authz: BUYER → 403, CHAIN_OWNER → 403, no token → 401', async () => {
      const buyerToken = await seedBuyerToken();
      const chainOwnerToken = await seedChainOwnerToken();
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices/projection?period=2026-07')
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices/projection?period=2026-07')
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).get(
            '/admin/invoices/projection?period=2026-07',
          )
        ).status,
      ).toBe(401);
    });

    // ── Authorization tests ───────────────────────────────────────────────────

    it('authz: BUYER → 403, CHAIN_OWNER → 403, no token → 401', async () => {
      const buyerToken = await seedBuyerToken();
      const chainOwnerToken = await seedChainOwnerToken();
      const { invoice } = await seedInvoice('DRAFT');

      // GET list
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices')
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices')
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (await request(app.getHttpServer()).get('/admin/invoices')).status,
      ).toBe(401);

      // PATCH issue
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/issue`)
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/issue`)
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).patch(
            `/admin/invoices/${invoice.id}/issue`,
          )
        ).status,
      ).toBe(401);

      // GET statement
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/invoices/${invoice.id}/statement`)
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/invoices/${invoice.id}/statement`)
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).get(
            `/admin/invoices/${invoice.id}/statement`,
          )
        ).status,
      ).toBe(401);

      // PATCH recompute
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/recompute`)
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/recompute`)
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).patch(
            `/admin/invoices/${invoice.id}/recompute`,
          )
        ).status,
      ).toBe(401);

      // PATCH mark-paid
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/mark-paid`)
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/mark-paid`)
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer()).patch(
            `/admin/invoices/${invoice.id}/mark-paid`,
          )
        ).status,
      ).toBe(401);
    });

    // ── Invoice number (SO-{redni}/{godina}, assigned at issue time) ───

    it('PATCH :id/issue assigns SO-{seq}/{year}; DRAFT has none; re-issue keeps it', async () => {
      const admin = await seedAdmin();
      const year = invoiceNumberYearOf(new Date());
      const { invoice } = await seedInvoice('DRAFT');
      expect(invoice.number).toBeNull();

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body.number).toBe(`SO-1/${year}`);

      // Idempotent re-issue: the number is frozen with the rest of the row.
      const again = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(again.status).toBe(200);
      expect(again.body.number).toBe(`SO-1/${year}`);

      // A second invoice issued the same year continues the sequence.
      const { invoice: second } = await seedInvoice('DRAFT', {
        name: 'OtherChain',
        period: '2026-05',
      });
      const res2 = await request(app.getHttpServer())
        .patch(`/admin/invoices/${second.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res2.status).toBe(200);
      expect(res2.body.number).toBe(`SO-2/${year}`);
    });

    it('concurrent issues never share a number (unique + retry in the tx)', async () => {
      const admin = await seedAdmin();
      const year = invoiceNumberYearOf(new Date());
      const seeded = await Promise.all([
        seedInvoice('DRAFT', { name: 'RaceA', period: '2026-04' }),
        seedInvoice('DRAFT', { name: 'RaceB', period: '2026-04' }),
      ]);
      const responses = await Promise.all(
        seeded.map(({ invoice }) =>
          request(app.getHttpServer())
            .patch(`/admin/invoices/${invoice.id}/issue`)
            .set('authorization', `Bearer ${admin.token}`),
        ),
      );
      for (const res of responses) expect(res.status).toBe(200);
      const numbers = responses.map((res) => res.body.number as string).sort();
      expect(numbers).toEqual([`SO-1/${year}`, `SO-2/${year}`]);
    });

    it('GET list + statement surface the number (and the chain company registration number)', async () => {
      const admin = await seedAdmin();
      const { chain, invoice } = await seedInvoice('DRAFT');
      await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);

      const list = await request(app.getHttpServer())
        .get('/admin/invoices?period=2026-06')
        .set('authorization', `Bearer ${admin.token}`);
      expect(list.status).toBe(200);
      expect(list.body.items[0].number).toBe(
        `SO-1/${invoiceNumberYearOf(new Date())}`,
      );

      const statement = await request(app.getHttpServer())
        .get(`/admin/invoices/${invoice.id}/statement`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(statement.status).toBe(200);
      expect(statement.body.invoice.number).toBe(
        `SO-1/${invoiceNumberYearOf(new Date())}`,
      );
      expect(statement.body.chain.registrationNumber).toBe(
        chain.registrationNumber,
      );
    });

    // ── PDF in the email + admin download ───────────────────────────────────

    /** supertest with a binary parser so `res.body` is the raw PDF Buffer. */
    function getBinary(url: string, token: string) {
      return request(app.getHttpServer())
        .get(url)
        .set('authorization', `Bearer ${token}`)
        .buffer()
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            cb(null, Buffer.concat(chunks));
          });
        });
    }

    it('issue mail carries the PDF attachment; idempotent re-issue sends nothing new', async () => {
      const admin = await seedAdmin();
      const year = invoiceNumberYearOf(new Date());
      const { chain, invoice } = await seedInvoice('DRAFT');
      await seedOwnerFor(chain.id);

      const res = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);

      expect(email.sent.length).toBe(1);
      const attachments = email.sent[0]?.attachments;
      expect(attachments?.length).toBe(1);
      const attachment = attachments?.[0];
      expect(attachment?.filename).toBe(`Faktura-SO-1-${year}.pdf`);
      expect(attachment?.contentType).toBe('application/pdf');
      expect(attachment?.content.length).toBeGreaterThan(1000);
      expect(attachment?.content.subarray(0, 5).toString()).toBe('%PDF-');

      // Idempotent re-issue → no transition → no second mail, no attachment.
      const again = await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(again.status).toBe(200);
      expect(email.sent.length).toBe(1);
    });

    it('GET :id/pdf streams the issued document; DRAFT → 409 INVOICE_NOT_ISSUED', async () => {
      const admin = await seedAdmin();
      const year = invoiceNumberYearOf(new Date());
      const { invoice } = await seedInvoice('DRAFT');

      // DRAFT: nema broja ni pravne snage — nothing to download.
      const draft = await request(app.getHttpServer())
        .get(`/admin/invoices/${invoice.id}/pdf`)
        .set('authorization', `Bearer ${admin.token}`);
      expect(draft.status).toBe(409);
      expect(draft.body.code).toBe('INVOICE_NOT_ISSUED');

      await request(app.getHttpServer())
        .patch(`/admin/invoices/${invoice.id}/issue`)
        .set('authorization', `Bearer ${admin.token}`);

      const res = await getBinary(
        `/admin/invoices/${invoice.id}/pdf`,
        admin.token,
      );
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename="Faktura-SO-1-${year}.pdf"`,
      );
      expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('GET :id/pdf authz: 401 unauthenticated, 403 buyer/chain owner, 404 unknown', async () => {
      const admin = await seedAdmin();
      const buyerToken = await seedBuyerToken();
      const chainOwnerToken = await seedChainOwnerToken();
      const { invoice } = await seedInvoice('ISSUED');

      expect(
        (
          await request(app.getHttpServer()).get(
            `/admin/invoices/${invoice.id}/pdf`,
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/invoices/${invoice.id}/pdf`)
            .set('authorization', `Bearer ${buyerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/invoices/${invoice.id}/pdf`)
            .set('authorization', `Bearer ${chainOwnerToken}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/invoices/00000000-0000-0000-0000-000000000000/pdf')
            .set('authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(404);
    });
  },
);
