import { and, eq, gt, sql } from 'drizzle-orm';
import { type DbExecutor } from './client';
import { dailyOffers } from './schema';

// Atomic, DB-level inventory operations (backend-only). NEVER read-then-write:
// the decrement is a single conditional UPDATE ... RETURNING, so a sold-out race
// resolves in the database — exactly one of N concurrent reservers wins.

/** Take one bag; returns the updated offer, or null if it was already sold out. */
export async function decrementBag(db: DbExecutor, dailyOfferId: string) {
  const [row] = await db
    .update(dailyOffers)
    .set({ bagCountRemaining: sql`${dailyOffers.bagCountRemaining} - 1` })
    .where(and(eq(dailyOffers.id, dailyOfferId), gt(dailyOffers.bagCountRemaining, 0)))
    .returning();
  return row ?? null;
}

/** Return one bag on cancel; never restores above the total. */
export async function restoreBag(db: DbExecutor, dailyOfferId: string) {
  const [row] = await db
    .update(dailyOffers)
    .set({ bagCountRemaining: sql`${dailyOffers.bagCountRemaining} + 1` })
    .where(
      and(
        eq(dailyOffers.id, dailyOfferId),
        sql`${dailyOffers.bagCountRemaining} < ${dailyOffers.bagCountTotal}`,
      ),
    )
    .returning();
  return row ?? null;
}
