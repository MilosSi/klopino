import { eq } from 'drizzle-orm';
import { createDbClient, type DbClient } from './client';
import { resolveTestDatabaseUrl, truncateTestTables } from './testing';
import {
  bagCategoryLimits,
  chains,
  dailyOffers,
  offerTemplateLines,
  offerTemplates,
  venues,
} from './schema';

let pibSeq = 0;
const nextPib = (): string => `97${String(pibSeq++).padStart(6, '0')}`;

/**
 * Asserts the promise rejects with the given Postgres error code. Drizzle wraps
 * driver errors (DrizzleQueryError with the PostgresError as `cause`), so the
 * code may live on the error itself or on its cause — accept either.
 */
async function expectPgError(promise: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  if (caught === undefined) throw new Error(`expected Postgres error ${code}, query succeeded`);
  const err = caught as { code?: string; cause?: { code?: string } };
  expect(err.code ?? err.cause?.code).toBe(code);
}

async function makeVenue(db: DbClient): Promise<{ chainId: string; venueId: string }> {
  const [chain] = await db
    .insert(chains)
    .values({ name: `F10 Chain ${nextPib()}`, pib: nextPib(), registrationNumber: nextPib() })
    .returning();
  if (!chain) throw new Error('expected a chain row');
  const [venue] = await db
    .insert(venues)
    .values({
      chainId: chain.id,
      name: 'F10 Venue',
      type: 'BAKERY',
      address: 'Test 1',
      lat: 44.8,
      lng: 20.4,
      pib: nextPib(),
    })
    .returning();
  if (!venue) throw new Error('expected a venue row');
  return { chainId: chain.id, venueId: venue.id };
}

async function makeTemplate(db: DbClient, venueId: string): Promise<string> {
  const [tpl] = await db
    .insert(offerTemplates)
    .values({
      venueId,
      daysOfWeek: [1, 2, 3],
      windowStartLocal: '19:30',
      windowEndLocal: '20:30',
    })
    .returning();
  if (!tpl) throw new Error('expected a template row');
  return tpl.id;
}

// Bag-category constraints (CLAUDE.md: limits enforced in the DB, not
// just in code). Needs Postgres + migrations — run with RUN_DB_TESTS=1.
describe.skipIf(!process.env.RUN_DB_TESTS)('bag category DB constraints', () => {
  let db: DbClient;

  beforeAll(async () => {
    db = createDbClient(resolveTestDatabaseUrl(), { onnotice: () => undefined });
    // Fixture ids are deterministic sequences, so every run starts clean.
    await truncateTestTables(db, ['chains', 'buyers', 'users']);
  });

  describe('offer_template_lines', () => {
    it('rejects a 2nd live line for the same (template, category); soft-delete frees it', async () => {
      const { venueId } = await makeVenue(db);
      const templateId = await makeTemplate(db, venueId);

      const [line1] = await db
        .insert(offerTemplateLines)
        .values({ templateId, category: 'STANDARD', bagCount: 3, price: 400 })
        .returning();
      if (!line1) throw new Error('expected a line row');

      // Max ONE live line per category per template.
      await expectPgError(
        db
          .insert(offerTemplateLines)
          .values({ templateId, category: 'STANDARD', bagCount: 5, price: 450 }),
        '23505',
      );

      // ...but the unique is partial (WHERE deleted_at IS NULL): soft-deleting
      // the first line frees the category for a new live line.
      await db
        .update(offerTemplateLines)
        .set({ deletedAt: new Date() })
        .where(eq(offerTemplateLines.id, line1.id));
      const [line2] = await db
        .insert(offerTemplateLines)
        .values({ templateId, category: 'STANDARD', bagCount: 5, price: 450 })
        .returning();
      expect(line2?.id).toBeDefined();
      expect(line2?.id).not.toBe(line1.id);
    });
  });

  describe('daily_offers', () => {
    const offerValues = (venueId: string) => ({
      venueId,
      date: '2026-08-10',
      bagCountTotal: 3,
      bagCountRemaining: 3,
      price: 400,
      windowStartUtc: new Date('2026-08-10T17:30:00Z'),
      windowEndUtc: new Date('2026-08-10T18:30:00Z'),
    });

    it('rejects a duplicate live (venue, date, category)', async () => {
      const { venueId } = await makeVenue(db);
      await db.insert(dailyOffers).values({ ...offerValues(venueId), category: 'STANDARD' });
      await expectPgError(
        db.insert(dailyOffers).values({ ...offerValues(venueId), category: 'STANDARD' }),
        '23505',
      );
    });

    it('allows a DIFFERENT category on the same venue+day (multi-category)', async () => {
      const { venueId } = await makeVenue(db);
      await db.insert(dailyOffers).values({ ...offerValues(venueId), category: 'STANDARD' });
      const [gurman] = await db
        .insert(dailyOffers)
        .values({ ...offerValues(venueId), category: 'GURMAN', price: 800 })
        .returning();
      expect(gurman?.id).toBeDefined();
      const live = await db.select().from(dailyOffers).where(eq(dailyOffers.venueId, venueId));
      expect(live).toHaveLength(2);
      expect(new Set(live.map((o) => o.category))).toEqual(new Set(['STANDARD', 'GURMAN']));
    });
  });

  describe('bag_category_limits', () => {
    it('has the three seeded platform ranges', async () => {
      const rows = await db.select().from(bagCategoryLimits);
      const byCategory = new Map(rows.map((r) => [r.category, [r.minPrice, r.maxPrice]]));
      expect(byCategory.get('STANDARD')).toEqual([200, 500]);
      expect(byCategory.get('PREMIUM')).toEqual([501, 700]);
      expect(byCategory.get('GURMAN')).toEqual([701, 1000]);
    });

    it('rejects a range where min > max (check)', async () => {
      await expectPgError(
        db
          .update(bagCategoryLimits)
          .set({ minPrice: 700, maxPrice: 501 })
          .where(eq(bagCategoryLimits.category, 'PREMIUM')),
        '23514',
      );
    });
  });
});
