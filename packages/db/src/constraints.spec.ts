import { eq } from 'drizzle-orm';
import { createDbClient, type DbClient } from './client';
import { resolveTestDatabaseUrl, truncateTestTables } from './testing';
import { buyers, chains, dailyOffers, users, venues } from './schema';

let pibSeq = 0;
const nextPib = (): string => `96${String(pibSeq++).padStart(6, '0')}`;

// DB-level constraint guarantees (CLAUDE.md: limits enforced in the DB, not just
// in code). Needs Postgres + migrations — runs under `pnpm test:db` (the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)('DB constraints', () => {
  let db: DbClient;

  beforeAll(async () => {
    db = createDbClient(resolveTestDatabaseUrl(), { onnotice: () => undefined });
    // Fixture ids are deterministic sequences, so every run starts clean.
    await truncateTestTables(db, ['chains', 'buyers', 'users']);
  });

  it('stores identity emails only in canonical form (trimmed, lower-case)', async () => {
    await expect(
      db.insert(buyers).values({
        name: 'A',
        email: 'Mixed.Case@Example.com',
        passwordHash: 'h',
        phone: '+381601111111',
      }),
    ).rejects.toThrow();
    const [chain] = await db
      .insert(chains)
      .values({ name: 'Canon', pib: nextPib(), registrationNumber: nextPib() })
      .returning();
    if (!chain) throw new Error('expected a chain');
    await expect(
      db.insert(users).values({
        chainId: chain.id,
        email: ' staff@example.com',
        passwordHash: 'h',
        name: 'S',
        role: 'VENUE_STAFF',
      }),
    ).rejects.toThrow();
  });

  it('rejects a duplicate buyer email but allows a shared phone', async () => {
    const email = `buyer${nextPib()}@x.test`;
    // Two buyers can share a phone (unverified ⇒ not unique)...
    await db.insert(buyers).values({ name: 'A', email, passwordHash: 'h', phone: '+381601111111' });
    await db.insert(buyers).values({
      name: 'B',
      email: `other${nextPib()}@x.test`,
      passwordHash: 'h',
      phone: '+381601111111',
    });
    // ...but a live duplicate email is rejected.
    await expect(
      db.insert(buyers).values({ name: 'C', email, passwordHash: 'h', phone: '+381602222222' }),
    ).rejects.toThrow();
  });

  it('partial unique: a soft-deleted buyer frees its email for re-registration', async () => {
    const email = `rebuyer${nextPib()}@x.test`;
    const [b1] = await db
      .insert(buyers)
      .values({ name: 'A', email, passwordHash: 'h', phone: '+381603333333' })
      .returning();
    if (!b1) throw new Error('expected a buyer');
    await db.update(buyers).set({ deletedAt: new Date() }).where(eq(buyers.id, b1.id));
    const [b2] = await db
      .insert(buyers)
      .values({ name: 'A2', email, passwordHash: 'h', phone: '+381603333333' })
      .returning();
    expect(b2?.id).toBeDefined();
    expect(b2?.id).not.toBe(b1.id);
  });

  it('partial unique: a soft-deleted account frees its email for re-invite', async () => {
    const [chain] = await db
      .insert(chains)
      .values({ name: 'Reuse Chain', pib: nextPib(), registrationNumber: nextPib() })
      .returning();
    if (!chain) throw new Error('expected a chain');
    const email = `reuse${nextPib()}@x.test`;
    const [u1] = await db
      .insert(users)
      .values({ chainId: chain.id, email, passwordHash: 'h', name: 'A', role: 'VENUE_STAFF' })
      .returning();
    if (!u1) throw new Error('expected a user');

    // a live duplicate is rejected...
    await expect(
      db
        .insert(users)
        .values({ chainId: chain.id, email, passwordHash: 'h', name: 'B', role: 'VENUE_STAFF' }),
    ).rejects.toThrow();

    // ...but once the first is soft-deleted, the email is free again
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, u1.id));
    const [u2] = await db
      .insert(users)
      .values({ chainId: chain.id, email, passwordHash: 'h', name: 'B', role: 'VENUE_STAFF' })
      .returning();
    expect(u2?.id).toBeDefined();
    expect(u2?.id).not.toBe(u1.id);
  });

  it('partial unique: a soft-deleted chain frees its PIB', async () => {
    const pib = nextPib();
    const [c1] = await db
      .insert(chains)
      .values({ name: 'PIB Chain', pib, registrationNumber: nextPib() })
      .returning();
    if (!c1) throw new Error('expected a chain');
    await expect(
      db.insert(chains).values({ name: 'Dup', pib, registrationNumber: nextPib() }),
    ).rejects.toThrow();

    await db.update(chains).set({ deletedAt: new Date() }).where(eq(chains.id, c1.id));
    const [c2] = await db
      .insert(chains)
      .values({ name: 'Reused', pib, registrationNumber: nextPib() })
      .returning();
    expect(c2?.id).toBeDefined();
  });

  it('rejects a negative bagCountRemaining (check)', async () => {
    const [chain] = await db
      .insert(chains)
      .values({ name: 'Check Chain', pib: '99999990', registrationNumber: '99999990' })
      .returning();
    if (!chain) throw new Error('expected a chain row');
    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: 'Check Test',
        type: 'BAKERY',
        address: 'Test 1',
        lat: 44.8,
        lng: 20.4,
        pib: '99999999',
      })
      .returning();
    if (!venue) throw new Error('expected a venue row');

    await expect(
      db.insert(dailyOffers).values({
        venueId: venue.id,
        category: 'STANDARD',
        date: '2026-06-15',
        bagCountTotal: 3,
        bagCountRemaining: -1,
        price: 400,
        windowStartUtc: new Date('2026-06-15T17:30:00Z'),
        windowEndUtc: new Date('2026-06-15T18:30:00Z'),
      }),
    ).rejects.toThrow();
  });
});
