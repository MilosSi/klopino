import { eq } from 'drizzle-orm';
import { createDbClient, type DbClient } from './client';
import { resolveTestDatabaseUrl, truncateTestTables } from './testing';
import {
  billingItems,
  buyers,
  chainPricing,
  chains,
  dailyOffers,
  invoices,
  reservationEvents,
  reservations,
  venues,
} from './schema';

let seq = 0;
const next = (): string => `55${String(seq++).padStart(6, '0')}`;

// Reservations, their event log and billing items are the record disputes and
// invoices are reconciled from. The application only soft-deletes; these
// tests pin that the database refuses to lose that history even to a stray
// hard DELETE, and refuses malformed money/period values.
describe.skipIf(!process.env.RUN_DB_TESTS)('financial and audit record integrity', () => {
  let db: DbClient;

  beforeAll(async () => {
    db = createDbClient(resolveTestDatabaseUrl(), { onnotice: () => undefined });
    // Fixture ids are deterministic sequences, so every run starts clean.
    await truncateTestTables(db, ['chains', 'buyers', 'users']);
  });

  afterAll(async () => {
    await db.$client.end();
  });

  async function seedCollectedReservation() {
    const [chain] = await db
      .insert(chains)
      .values({ name: 'Integrity', pib: next(), registrationNumber: next() })
      .returning();
    if (!chain) throw new Error('chain');
    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: 'V',
        type: 'BAKERY',
        address: 'A',
        lat: 44.8,
        lng: 20.4,
        pib: next(),
      })
      .returning();
    if (!venue) throw new Error('venue');
    const [buyer] = await db
      .insert(buyers)
      .values({
        name: 'B',
        email: `b${next()}@example.com`,
        passwordHash: 'h',
        phone: '+381600000000',
      })
      .returning();
    if (!buyer) throw new Error('buyer');
    const [offer] = await db
      .insert(dailyOffers)
      .values({
        venueId: venue.id,
        category: 'STANDARD',
        date: '2026-06-15',
        bagCountTotal: 1,
        bagCountRemaining: 0,
        price: 400,
        windowStartUtc: new Date('2026-06-15T17:30:00Z'),
        windowEndUtc: new Date('2026-06-15T18:30:00Z'),
      })
      .returning();
    if (!offer) throw new Error('offer');
    const [reservation] = await db
      .insert(reservations)
      .values({
        dailyOfferId: offer.id,
        venueId: venue.id,
        buyerId: buyer.id,
        date: '2026-06-15',
        code: '1234',
      })
      .returning();
    if (!reservation) throw new Error('reservation');
    await db
      .insert(reservationEvents)
      .values({ reservationId: reservation.id, event: 'RESERVE', actor: 'BUYER' });
    await db.insert(billingItems).values({
      venueId: venue.id,
      reservationId: reservation.id,
      type: 'BAG_FEE',
      amount: 80,
      period: '2026-06',
    });
    return { chain, venue, buyer, offer, reservation };
  }

  it('refuses a hard DELETE of a venue, buyer or offer that has reservation history', async () => {
    const s = await seedCollectedReservation();
    await expect(db.delete(venues).where(eq(venues.id, s.venue.id))).rejects.toThrow();
    await expect(db.delete(buyers).where(eq(buyers.id, s.buyer.id))).rejects.toThrow();
    await expect(db.delete(dailyOffers).where(eq(dailyOffers.id, s.offer.id))).rejects.toThrow();
    const kept = await db.select().from(reservations).where(eq(reservations.id, s.reservation.id));
    expect(kept).toHaveLength(1);
  });

  it('refuses a hard DELETE of a reservation that has events or billing items', async () => {
    const s = await seedCollectedReservation();
    await expect(
      db.delete(reservations).where(eq(reservations.id, s.reservation.id)),
    ).rejects.toThrow();
    const events = await db
      .select()
      .from(reservationEvents)
      .where(eq(reservationEvents.reservationId, s.reservation.id));
    const items = await db
      .select()
      .from(billingItems)
      .where(eq(billingItems.reservationId, s.reservation.id));
    expect(events).toHaveLength(1);
    expect(items).toHaveLength(1);
  });

  it('rejects non-positive chain prices', async () => {
    await expect(
      db
        .insert(chains)
        .values({ name: 'Free', pib: next(), registrationNumber: next(), bagFee: 0 }),
    ).rejects.toThrow();
    await expect(
      db.insert(chains).values({
        name: 'Free',
        pib: next(),
        registrationNumber: next(),
        monthlyFeePerVenue: 0,
      }),
    ).rejects.toThrow();
  });

  it('rejects a malformed billing period on items, invoices and pricing rows', async () => {
    const s = await seedCollectedReservation();
    for (const period of ['2026-6', 'jun-2026', '2026-13', '2026-00', '2026-06-01']) {
      await expect(
        db
          .insert(billingItems)
          .values({ venueId: s.venue.id, type: 'MONTHLY_FEE', amount: 1000, period }),
      ).rejects.toThrow();
      await expect(
        db.insert(invoices).values({ chainId: s.chain.id, period, total: 0 }),
      ).rejects.toThrow();
      await expect(
        db.insert(chainPricing).values({
          chainId: s.chain.id,
          feeModel: 'FIXED',
          bagFee: 80,
          monthlyFeePerVenue: 1000,
          validFromPeriod: period,
        }),
      ).rejects.toThrow();
    }
  });
});
