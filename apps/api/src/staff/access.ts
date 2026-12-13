import { type DbExecutor } from '@so/db/client';
import { userVenues, users, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { canAccessVenue, type StaffContext } from '@so/domain';
import { and, eq } from 'drizzle-orm';

// Data-layer RBAC scope resolution. Turns a stored account into the pure
// domain StaffContext and the concrete venue set it may reach — always filtering
// soft-deleted accounts/assignments/venues, so a deactivated worker assignment
// (worker mobility) or a removed venue drops out of scope automatically.

/** Load a staff account's pure RBAC context, or null if missing/soft-deleted. */
export async function loadStaffContext(
  db: DbExecutor,
  userId: string,
): Promise<StaffContext | null> {
  const [user] = await db
    .select({ role: users.role, chainId: users.chainId })
    .from(users)
    .where(and(eq(users.id, userId), notDeleted(users)));
  if (!user) {
    return null;
  }
  if (user.role === 'ADMIN') {
    return { role: 'ADMIN' };
  }
  if (user.role === 'CHAIN_OWNER') {
    // The users_admin_no_chain CHECK guarantees a non-admin row has a chainId;
    // the guard narrows `string | null` and fails loudly if the invariant breaks.
    if (!user.chainId) {
      throw new Error(`CHAIN_OWNER ${userId} has no chainId`);
    }
    return { role: 'CHAIN_OWNER', chainId: user.chainId };
  }
  const assignments = await db
    .select({ venueId: userVenues.venueId })
    .from(userVenues)
    .where(and(eq(userVenues.userId, userId), notDeleted(userVenues)));
  return { role: user.role, venueIds: assignments.map((a) => a.venueId) };
}

/** The live venue ids an account may access (chain owner → whole chain). */
export async function accessibleVenueIds(
  db: DbExecutor,
  userId: string,
): Promise<string[]> {
  const ctx = await loadStaffContext(db, userId);
  if (!ctx) {
    return [];
  }
  if (ctx.role === 'ADMIN') {
    // Platform admin reaches every live venue.
    const rows = await db
      .select({ id: venues.id })
      .from(venues)
      .where(notDeleted(venues));
    return rows.map((r) => r.id);
  }
  if (ctx.role === 'CHAIN_OWNER') {
    const rows = await db
      .select({ id: venues.id })
      .from(venues)
      .where(and(eq(venues.chainId, ctx.chainId), notDeleted(venues)));
    return rows.map((r) => r.id);
  }
  return [...ctx.venueIds];
}

/** Whether an account may reach a specific venue — the per-request IDOR check. */
export async function userCanAccessVenue(
  db: DbExecutor,
  userId: string,
  venue: { id: string; chainId: string },
): Promise<boolean> {
  const ctx = await loadStaffContext(db, userId);
  return ctx !== null && canAccessVenue(ctx, venue);
}
