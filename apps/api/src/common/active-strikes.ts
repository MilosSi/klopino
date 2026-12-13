import { notDeleted } from '@so/db/soft-delete';
import { strikes } from '@so/db/schema';
import { gt, sql, type SQL } from 'drizzle-orm';

/**
 * A strike counts toward a ban while it is not soft-deleted and has not
 * expired yet (`expiresAt > now`, rolling window from @so/domain
 * `strikeExpiresAt`). The one SQL form of that rule for every count.
 */
export function activeStrikesWhere(now: Date): SQL {
  return sql`(${notDeleted(strikes)} and ${gt(strikes.expiresAt, now)})`;
}
