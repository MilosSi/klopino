import { eq } from 'drizzle-orm';
import { createDbClient, type DbClient } from './client';
import { resolveTestDatabaseUrl, truncateTestTables } from './testing';
import { decrementBag, restoreBag } from './inventory';
import { chains, dailyOffers, venues } from './schema';

let pibSeq = 0;
const nextPib = (): string => `70${String(pibSeq++).padStart(6, '0')}`;

// Real-DB concurrency guarantees. Needs Postgres + migrations — run with
// `pnpm test:db` (RUN_DB_TESTS=1 against TEST_DATABASE_URL).
describe.skipIf(!process.env.RUN_DB_TESTS)('atomic inventory', () => {
  let db: DbClient;

  beforeAll(async () => {
    db = createDbClient(resolveTestDatabaseUrl(), { onnotice: () => undefined });
    // Fixture ids are deterministic sequences, so every run starts clean.
    await truncateTestTables(db, ['chains', 'buyers', 'users']);
  });

  async function seedOneBagOffer(): Promise<string> {
    const [chain] = await db
      .insert(chains)
      .values({ name: 'Inventory Chain', pib: nextPib(), registrationNumber: nextPib() })
      .returning();
    if (!chain) throw new Error('expected a chain');
    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: 'Inventory Test',
        type: 'BAKERY',
        address: 'Testna 1',
        lat: 44.8,
        lng: 20.4,
        pib: nextPib(),
      })
      .returning();
    if (!venue) throw new Error('expected a venue');
    const [offer] = await db
      .insert(dailyOffers)
      .values({
        venueId: venue.id,
        category: 'STANDARD',
        date: '2026-06-15',
        bagCountTotal: 1,
        bagCountRemaining: 1,
        price: 400,
        windowStartUtc: new Date('2026-06-15T17:30:00Z'),
        windowEndUtc: new Date('2026-06-15T18:30:00Z'),
      })
      .returning();
    if (!offer) throw new Error('expected an offer');
    return offer.id;
  }

  it('exactly one of 10 concurrent reservers wins the last bag', async () => {
    const offerId = await seedOneBagOffer();

    const results = await Promise.all(Array.from({ length: 10 }, () => decrementBag(db, offerId)));

    expect(results.filter((row) => row !== null)).toHaveLength(1);
    const [offer] = await db.select().from(dailyOffers).where(eq(dailyOffers.id, offerId));
    expect(offer?.bagCountRemaining).toBe(0);
  });

  it('restore returns a bag but never above the total', async () => {
    const offerId = await seedOneBagOffer();
    await decrementBag(db, offerId); // remaining 1 → 0

    expect((await restoreBag(db, offerId))?.bagCountRemaining).toBe(1);
    expect(await restoreBag(db, offerId)).toBeNull(); // already at total
  });
});
