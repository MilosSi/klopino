import { inArray } from 'drizzle-orm';
import type { DbClient } from '../../packages/db/src/client';
import {
  billingItems,
  dailyOffers,
  disputes,
  ratings,
  reservationEvents,
  reservations,
  strikes,
} from '../../packages/db/src/schema';

/**
 * Dev-only: remove the reservation history of demo venues so a script can
 * regenerate it. The schema RESTRICTs hard deletes of that history, so it is
 * removed explicitly, children first — never by cascade. Callers must have
 * passed the local-database guard (resolveDevDatabaseUrl).
 */
export async function deleteDemoVenueHistory(
  db: DbClient,
  venueIds: readonly string[],
): Promise<void> {
  if (venueIds.length === 0) return;
  const ids = [...venueIds];
  await db.transaction(async (tx) => {
    const owned = tx
      .select({ id: reservations.id })
      .from(reservations)
      .where(inArray(reservations.venueId, ids));
    await tx.delete(billingItems).where(inArray(billingItems.venueId, ids));
    await tx.delete(ratings).where(inArray(ratings.reservationId, owned));
    await tx.delete(disputes).where(inArray(disputes.reservationId, owned));
    await tx.delete(strikes).where(inArray(strikes.reservationId, owned));
    await tx.delete(reservationEvents).where(inArray(reservationEvents.reservationId, owned));
    await tx.delete(reservations).where(inArray(reservations.venueId, ids));
    await tx.delete(dailyOffers).where(inArray(dailyOffers.venueId, ids));
  });
}
