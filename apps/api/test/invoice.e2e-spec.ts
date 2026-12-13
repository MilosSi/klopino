import { Test } from '@nestjs/testing';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  billingItems,
  buyers,
  chains,
  dailyOffers,
  invoices,
  reservations,
  venues,
} from '@so/db/schema';
import { buyerValues } from './fixtures';
import { and, eq } from 'drizzle-orm';
import { AppModule } from './../src/app.module';
import { InvoiceService } from './../src/billing/invoice.service';
import { DB_CLIENT } from './../src/db/db.module';
import { ReservationService } from './../src/reservation/reservation.service';

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

const PERIOD = '2026-07';
const COLLECT_AT = new Date('2026-07-15T18:00:00Z'); // inside the window
let seq = 0;
const uniq = (): string => `${seq++}`.padStart(6, '0');

// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)('InvoiceService (e2e, DB)', () => {
  let db: DbClient;
  let invoiceSvc: InvoiceService;
  let reservationSvc: ReservationService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    db = moduleRef.get<DbClient>(DB_CLIENT);
    invoiceSvc = moduleRef.get(InvoiceService);
    reservationSvc = moduleRef.get(ReservationService);
  });

  beforeEach(async () => {
    await truncateTestTables(db, [
      'chains',
      'venues',
      'buyers',
      'daily_offers',
      'reservations',
      'reservation_events',
      'billing_items',
      'invoices',
      'strikes',
    ]);
  });

  async function seedChain(
    bagFee: number,
    monthlyFeePerVenue: number,
    // A chain's trial config, consulted for venues whose
    // OWN trial has not started yet (pending — both markers null). Defaults
    // to "no trial" so every pre-existing suite stays billable as before.
    trial: { trialDays?: number; trialUntil?: Date | null } = {},
  ): Promise<string> {
    const c = first(
      await db
        .insert(chains)
        .values({
          name: 'C',
          pib: uniq(),
          registrationNumber: uniq(),
          bagFee,
          monthlyFeePerVenue,
          ...(trial.trialDays !== undefined
            ? { trialDays: trial.trialDays }
            : {}),
          ...(trial.trialUntil !== undefined
            ? { trialUntil: trial.trialUntil }
            : {}),
        })
        .returning(),
      'chain',
    );
    return c.id;
  }

  async function seedVenue(
    chainId: string,
    status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE',
    // Default is a trial long expired, so every pre-trial suite stays
    // billable exactly as before; tests opt into an active trial explicitly.
    trialEndsAt: Date | null = new Date('2026-01-01T00:00:00Z'),
    // Only a PENDING venue (both trialEndsAt AND
    // trialStartedAt null) defers to the chain's trial config; a started
    // no-trial venue (trialEndsAt null, trialStartedAt set) is billed from day
    // one. Default: trialEndsAt non-null (a started/admin-set trial).
    trialStartedAt: Date | null = trialEndsAt !== null
      ? new Date('2025-12-01T00:00:00Z')
      : null,
    // Venues exist long before the periods under test unless a case says
    // otherwise — a venue is never billed for a month that ended before it
    // was created.
    createdAt: Date = new Date('2026-01-01T00:00:00Z'),
  ): Promise<string> {
    const v = first(
      await db
        .insert(venues)
        .values({
          chainId,
          name: 'V',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          pib: uniq(),
          status,
          trialEndsAt,
          trialStartedAt,
          createdAt,
        })
        .returning(),
      'venue',
    );
    return v.id;
  }

  async function seedBuyer(): Promise<string> {
    const b = first(
      await db
        .insert(buyers)
        .values(buyerValues({ phone: `+38160${uniq()}` }))
        .returning(),
      'buyer',
    );
    return b.id;
  }

  let daySeq = 0;
  /** Seed a RESERVED reservation for the venue and collect it (→ one BAG_FEE in PERIOD). */
  async function collectOneBag(venueId: string): Promise<void> {
    // Unique date per offer (one offer per venue+day); the window ends late in
    // July so COLLECT_AT is within VENUE_CONFIRM's bound (no lower bound, upper =
    // windowEnd + 60min). The billing period comes from COLLECT_AT, not the date.
    const day = String((daySeq++ % 28) + 1).padStart(2, '0');
    const offer = first(
      await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date: `2026-07-${day}`,
          bagCountTotal: 1,
          bagCountRemaining: 0,
          price: 400,
          windowStartUtc: new Date('2026-07-15T17:30:00Z'),
          windowEndUtc: new Date('2026-07-31T20:00:00Z'),
        })
        .returning(),
      'offer',
    );
    const res = first(
      await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId,
          buyerId: await seedBuyer(),
          date: `2026-07-${day}`,
          code: uniq().slice(-4),
        })
        .returning(),
      'reservation',
    );
    await reservationSvc.apply(
      res.id,
      { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
      COLLECT_AT,
    );
  }

  /** A reservation marked no-show then won on dispute (→ one DISPUTE_CORRECTION, no BAG_FEE). */
  async function noShowThenDisputeWin(venueId: string): Promise<string> {
    const day = String((daySeq++ % 28) + 1).padStart(2, '0');
    const offer = first(
      await db
        .insert(dailyOffers)
        .values({
          category: 'STANDARD',
          venueId,
          date: `2026-07-${day}`,
          bagCountTotal: 1,
          bagCountRemaining: 0,
          price: 400,
          windowStartUtc: new Date('2026-07-15T17:30:00Z'),
          windowEndUtc: new Date('2026-07-31T20:00:00Z'),
        })
        .returning(),
      'offer',
    );
    const res = first(
      await db
        .insert(reservations)
        .values({
          dailyOfferId: offer.id,
          venueId,
          buyerId: await seedBuyer(),
          date: `2026-07-${day}`,
          code: uniq().slice(-4),
        })
        .returning(),
      'reservation',
    );
    await reservationSvc.apply(
      res.id,
      { type: 'VENUE_NO_SHOW' },
      new Date('2026-07-15T18:00:00Z'),
    );
    await reservationSvc.apply(
      res.id,
      {
        type: 'DISPUTE_RESOLVE_BUYER',
        disputeOpenedAt: new Date('2026-07-15T19:00:00Z'),
      },
      new Date('2026-07-15T19:05:00Z'),
    );
    return res.id;
  }

  it('reproducibility with a dispute: one DISPUTE_CORRECTION, no double count', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v); // 1 BAG_FEE
    const disputed = await noShowThenDisputeWin(v); // 1 DISPUTE_CORRECTION, no BAG_FEE

    // the disputed reservation has exactly one fee item, of type DISPUTE_CORRECTION
    const feeItems = await db
      .select()
      .from(billingItems)
      .where(eq(billingItems.reservationId, disputed));
    expect(feeItems).toHaveLength(1);
    expect(feeItems[0]?.type).toBe('DISPUTE_CORRECTION');

    await invoiceSvc.generateDraftFor(PERIOD);
    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.chainId, chainId));
    // 2 fee-bearing outcomes × 80 + 1 venue × 1000 = 160 + 1000
    expect(inv?.total).toBe(1160);
  });

  it('reproducibility with an overridden dispute: correction + reversal net out, invoice == recomputed sum', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v); // 1 BAG_FEE
    const disputed = await noShowThenDisputeWin(v); // 1 DISPUTE_CORRECTION
    // Storno: the venue wins after all — the correction is
    // cancelled by a NEW negative row on the current period; nothing mutated.
    await reservationSvc.apply(
      disputed,
      { type: 'DISPUTE_OVERRIDE_VENUE' },
      new Date('2026-07-16T10:00:00Z'),
    );

    const feeItems = await db
      .select()
      .from(billingItems)
      .where(eq(billingItems.reservationId, disputed));
    expect(feeItems.map((item) => item.type).sort()).toEqual([
      'DISPUTE_CORRECTION',
      'DISPUTE_CORRECTION_REVERSAL',
    ]);
    expect(feeItems.reduce((sum, item) => sum + item.amount, 0)).toBe(0);

    await invoiceSvc.generateDraftFor(PERIOD);
    const inv = first(
      await db.select().from(invoices).where(eq(invoices.chainId, chainId)),
      'invoice',
    );
    // 1 collected bag × 80 + netted-out dispute (80 − 80) + 1 venue × 1000.
    expect(inv.total).toBe(1080);

    // The stored total stays reproducible from the item rows (invariant),
    // with the reversal included in the recompute.
    const items = await db
      .select()
      .from(billingItems)
      .innerJoin(venues, eq(billingItems.venueId, venues.id))
      .where(and(eq(venues.chainId, chainId), eq(billingItems.period, PERIOD)));
    const sum = items.reduce((acc, row) => acc + row.billing_items.amount, 0);
    expect(sum).toBe(inv.total);
  });

  it('reproducibility + monthly fee: invoice == sum(items) == bags×bagFee + venues×monthlyFee', async () => {
    const chainId = await seedChain(80, 1000);
    const v1 = await seedVenue(chainId);
    const v2 = await seedVenue(chainId);
    await collectOneBag(v1);
    await collectOneBag(v1);
    await collectOneBag(v2); // 3 bags total across the chain

    // a venue whose trial fully covers PERIOD (ends after the UTC
    // period end) contributes NO bag fees and NO monthly fee.
    const vTrial = await seedVenue(
      chainId,
      'ACTIVE',
      new Date('2026-09-15T00:00:00Z'),
    );
    await collectOneBag(vTrial); // collected, but the fee is silenced

    // a trial that expired MID-period (before COLLECT_AT on the 15th)
    // → the expiry month is charged IN FULL, and the bag is billed normally.
    const vExpired = await seedVenue(
      chainId,
      'ACTIVE',
      new Date('2026-07-10T00:00:00Z'),
    );
    await collectOneBag(vExpired);

    const result = await invoiceSvc.generateDraftFor(PERIOD);
    expect(result.monthlyFeeItems).toBe(3); // v1, v2, vExpired — never vTrial

    // The trial venue has NO billing items at all for the period.
    const trialItems = await db
      .select()
      .from(billingItems)
      .where(eq(billingItems.venueId, vTrial));
    expect(trialItems).toHaveLength(0);

    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.chainId, chainId), eq(invoices.period, PERIOD)));
    expect(inv?.status).toBe('DRAFT');
    // 4 billed bags × 80 + 3 billable venues × 1000 = 320 + 3000 = 3320
    expect(inv?.total).toBe(3320);

    const items = await db
      .select()
      .from(billingItems)
      .innerJoin(venues, eq(billingItems.venueId, venues.id))
      .where(and(eq(venues.chainId, chainId), eq(billingItems.period, PERIOD)));
    const sum = items.reduce((s, r) => s + r.billing_items.amount, 0);
    expect(sum).toBe(inv?.total);
  });

  it('a PENDING venue (never published, both trial markers null) in a FIRST_PUBLISH chain pays NOTHING while the chain trial covers the period, then bills once it no longer does', async () => {
    // trialDays 0 so the venue is billed the instant trialUntil stops
    // covering the period — no day-count fallback keeping it waived.
    const until = new Date('2026-09-01T00:00:00Z'); // outlives '2026-07', not '2026-09'
    const chainId = await seedChain(80, 1000, {
      trialDays: 0,
      trialUntil: until,
    });
    const v = await seedVenue(chainId, 'ACTIVE', null, null); // pending: never published

    // '2026-07' period end is 2026-08-01T00:00:00Z — strictly before `until`
    // → the chain trial covers it → waived, even though the venue itself has
    // no trialEndsAt/trialStartedAt yet.
    await invoiceSvc.generateDraftFor(PERIOD);
    const julyFee = await db
      .select()
      .from(billingItems)
      .where(
        and(eq(billingItems.venueId, v), eq(billingItems.type, 'MONTHLY_FEE')),
      );
    expect(julyFee).toHaveLength(0);

    // '2026-09' period end is 2026-10-01T00:00:00Z — `until` no longer
    // outlives it, and trialDays is 0 → billed in full.
    await invoiceSvc.generateDraftFor('2026-09');
    const septFee = await db
      .select()
      .from(billingItems)
      .where(
        and(
          eq(billingItems.venueId, v),
          eq(billingItems.type, 'MONTHLY_FEE'),
          eq(billingItems.period, '2026-09'),
        ),
      );
    expect(septFee).toHaveLength(1);
    expect(septFee[0]?.amount).toBe(1000);
  });

  it('a PENDING venue in a chain with NO trial at all (trialDays 0, no trialUntil) is billed from day one', async () => {
    const chainId = await seedChain(80, 1000, {
      trialDays: 0,
      trialUntil: null,
    });
    const v = await seedVenue(chainId, 'ACTIVE', null, null); // pending: never published

    await invoiceSvc.generateDraftFor(PERIOD);
    const fee = await db
      .select()
      .from(billingItems)
      .where(
        and(eq(billingItems.venueId, v), eq(billingItems.type, 'MONTHLY_FEE')),
      );
    expect(fee).toHaveLength(1);
    expect(fee[0]?.amount).toBe(1000);
  });

  it('a venue is not billed for a month that ended before it was created', async () => {
    const chainId = await seedChain(80, 1000);
    // Created in August (Belgrade) — after the July period closed.
    const later = await seedVenue(
      chainId,
      'ACTIVE',
      undefined,
      undefined,
      new Date('2026-08-03T09:00:00Z'),
    );
    // Created at 23:30 Belgrade on July 31st — still July: billed in full
    // (there is no proration).
    const lastMinute = await seedVenue(
      chainId,
      'ACTIVE',
      undefined,
      undefined,
      new Date('2026-07-31T21:30:00Z'),
    );

    await invoiceSvc.generateDraftFor(PERIOD);
    const fees = await db
      .select({ venueId: billingItems.venueId })
      .from(billingItems)
      .where(eq(billingItems.type, 'MONTHLY_FEE'));
    expect(fees.map((f) => f.venueId)).toEqual([lastMinute]);
    expect(fees.map((f) => f.venueId)).not.toContain(later);
  });

  it('per-chain price: items carry each chain’s fee; a later price change does not alter stored items', async () => {
    const chainA = await seedChain(80, 1000);
    const chainB = await seedChain(50, 700);
    const a = await seedVenue(chainA);
    const b = await seedVenue(chainB);
    await collectOneBag(a);
    await collectOneBag(b);

    const bagA = first(
      await db
        .select()
        .from(billingItems)
        .where(
          and(eq(billingItems.venueId, a), eq(billingItems.type, 'BAG_FEE')),
        ),
      'bag fee A',
    );
    const bagB = first(
      await db
        .select()
        .from(billingItems)
        .where(
          and(eq(billingItems.venueId, b), eq(billingItems.type, 'BAG_FEE')),
        ),
      'bag fee B',
    );
    expect(bagA.amount).toBe(80);
    expect(bagB.amount).toBe(50);

    // change chain A's price afterwards → stored item is unchanged
    await db.update(chains).set({ bagFee: 999 }).where(eq(chains.id, chainA));
    const [bagAagain] = await db
      .select()
      .from(billingItems)
      .where(eq(billingItems.id, bagA.id));
    expect(bagAagain?.amount).toBe(80);
  });

  it('idempotent: rerun creates no duplicate invoice/monthly-fee; an ISSUED invoice is frozen', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v);

    await invoiceSvc.generateDraftFor(PERIOD);
    const second = await invoiceSvc.generateDraftFor(PERIOD);
    expect(second.monthlyFeeItems).toBe(0); // no new monthly fee

    const invs = await db
      .select()
      .from(invoices)
      .where(eq(invoices.chainId, chainId));
    expect(invs).toHaveLength(1);
    const monthly = await db
      .select()
      .from(billingItems)
      .where(
        and(eq(billingItems.venueId, v), eq(billingItems.type, 'MONTHLY_FEE')),
      );
    expect(monthly).toHaveLength(1);

    // issue it, collect another bag, regenerate → ISSUED invoice total is frozen
    const inv = first(invs, 'invoice');
    await invoiceSvc.markIssued(inv.id);
    await collectOneBag(v);
    await invoiceSvc.generateDraftFor(PERIOD);
    const [after] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, inv.id));
    expect(after?.status).toBe('ISSUED');
    expect(after?.total).toBe(inv.total); // unchanged despite the new bag
  });

  it('a SUSPENDED venue with activity is still billed the monthly fee', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId, 'ACTIVE');
    await collectOneBag(v); // has a BAG_FEE in PERIOD
    await db
      .update(venues)
      .set({ status: 'SUSPENDED' })
      .where(eq(venues.id, v)); // paused before cron

    await invoiceSvc.generateDraftFor(PERIOD);
    const monthly = await db
      .select()
      .from(billingItems)
      .where(
        and(eq(billingItems.venueId, v), eq(billingItems.type, 'MONTHLY_FEE')),
      );
    expect(monthly).toHaveLength(1); // activity clause keeps it billable
  });

  it('owner deactivation: an idle month is free, a month with any pickup is billed in full', async () => {
    const chainId = await seedChain(80, 1000);
    const idle = await seedVenue(chainId, 'ACTIVE');
    await db
      .update(venues)
      .set({ deactivated: true })
      .where(eq(venues.id, idle));

    const worked = await seedVenue(chainId, 'ACTIVE');
    await collectOneBag(worked); // pickups happened, then deactivated mid-month
    await db
      .update(venues)
      .set({ deactivated: true })
      .where(eq(venues.id, worked));

    await invoiceSvc.generateDraftFor(PERIOD);

    const idleFee = await db
      .select()
      .from(billingItems)
      .where(
        and(
          eq(billingItems.venueId, idle),
          eq(billingItems.type, 'MONTHLY_FEE'),
        ),
      );
    expect(idleFee).toHaveLength(0); // no proration games: nothing happened, nothing billed

    const workedFee = await db
      .select()
      .from(billingItems)
      .where(
        and(
          eq(billingItems.venueId, worked),
          eq(billingItems.type, 'MONTHLY_FEE'),
        ),
      );
    expect(workedFee).toHaveLength(1); // any activity in the period → full monthly fee
  });

  it('a soft-deleted, never-active venue (added then removed) is not billed', async () => {
    const chainId = await seedChain(80, 1000);
    const live = await seedVenue(chainId);
    const mistaken = await seedVenue(chainId); // added by mistake, no activity
    await db
      .update(venues)
      .set({ deletedAt: new Date() })
      .where(eq(venues.id, mistaken));

    await invoiceSvc.generateDraftFor(PERIOD);
    const mistakenFee = await db
      .select()
      .from(billingItems)
      .where(
        and(
          eq(billingItems.venueId, mistaken),
          eq(billingItems.type, 'MONTHLY_FEE'),
        ),
      );
    expect(mistakenFee).toHaveLength(0); // deleted + no activity → never billed
    const liveFee = await db
      .select()
      .from(billingItems)
      .where(
        and(
          eq(billingItems.venueId, live),
          eq(billingItems.type, 'MONTHLY_FEE'),
        ),
      );
    expect(liveFee).toHaveLength(1);
  });

  it('no history mutation: a prior BAG_FEE row is untouched by a later correction + regen', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v);
    const original = first(
      await db
        .select()
        .from(billingItems)
        .where(
          and(eq(billingItems.venueId, v), eq(billingItems.type, 'BAG_FEE')),
        ),
      'bag fee',
    );

    // a dispute correction elsewhere + an invoice run must not edit the original row
    await noShowThenDisputeWin(v);
    await invoiceSvc.generateDraftFor(PERIOD);

    const [after] = await db
      .select()
      .from(billingItems)
      .where(eq(billingItems.id, original.id));
    expect(after?.amount).toBe(original.amount);
    expect(after?.type).toBe('BAG_FEE');
    expect(after?.deletedAt).toBeNull();
    expect(after?.updatedAt.getTime()).toBe(original.updatedAt.getTime()); // never UPDATEd
  });

  it('concurrent generateDraftFor double-fire: none reject, exactly one invoice', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v);

    const runs = await Promise.allSettled([
      invoiceSvc.generateDraftFor(PERIOD),
      invoiceSvc.generateDraftFor(PERIOD),
    ]);
    expect(runs.every((r) => r.status === 'fulfilled')).toBe(true);

    const invs = await db
      .select()
      .from(invoices)
      .where(eq(invoices.chainId, chainId));
    expect(invs).toHaveLength(1);
    const monthly = await db
      .select()
      .from(billingItems)
      .where(
        and(eq(billingItems.venueId, v), eq(billingItems.type, 'MONTHLY_FEE')),
      );
    expect(monthly).toHaveLength(1);
  });

  it('markIssued is atomic + idempotent: re-issuing returns the ISSUED invoice, no throw', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v);
    await invoiceSvc.generateDraftFor(PERIOD);
    const inv = first(
      await db.select().from(invoices).where(eq(invoices.chainId, chainId)),
      'invoice',
    );

    const issued = await invoiceSvc.markIssued(inv.id);
    expect(issued.updated).toBe(true); // THIS call performed DRAFT→ISSUED
    expect(issued.row.status).toBe('ISSUED');
    const again = await invoiceSvc.markIssued(inv.id); // idempotent no-op
    expect(again.updated).toBe(false); // the guarded UPDATE moved nothing
    expect(again.row.status).toBe('ISSUED');
    expect(again.row.issuedAt?.getTime()).toBe(issued.row.issuedAt?.getTime());
  });

  it('markPaid outcome: `updated` is true only for the call that performed ISSUED→PAID', async () => {
    const chainId = await seedChain(80, 1000);
    const v = await seedVenue(chainId);
    await collectOneBag(v);
    await invoiceSvc.generateDraftFor(PERIOD);
    const inv = first(
      await db.select().from(invoices).where(eq(invoices.chainId, chainId)),
      'invoice',
    );
    await invoiceSvc.markIssued(inv.id);

    const paid = await invoiceSvc.markPaid(inv.id);
    expect(paid.updated).toBe(true);
    expect(paid.row.status).toBe('PAID');
    const again = await invoiceSvc.markPaid(inv.id); // idempotent no-op
    expect(again.updated).toBe(false);
    expect(again.row.status).toBe('PAID');
    expect(again.row.paidAt?.getTime()).toBe(paid.row.paidAt?.getTime());
  });
});
