import { type DbExecutor } from '@so/db/client';
import { billingItems, chains, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  billingPeriodOf,
  isPeriodBefore,
  monthlyFeeWaivedFor,
} from '@so/domain';
import { and, eq } from 'drizzle-orm';
import { resolveChainPricingMany } from './chain-pricing';

type VenueBillableShape = Pick<
  typeof venues.$inferSelect,
  'status' | 'deactivated' | 'createdAt'
>;

/**
 * The monthly-fee rule, shared by invoice generation and both projections
 * (venue statement, admin current period) so they can never disagree. A venue
 * is billable for a period while it is operational (ACTIVE and not deactivated
 * by its owner) or if it had any activity (a billing item) in that period —
 * but never for a month that ended before the venue existed. No proration: a
 * worked month bills in full, an idle one is free.
 */
export function isBillableVenue(
  venue: VenueBillableShape,
  period: string,
  hadActivity: boolean,
): boolean {
  if (isPeriodBefore(period, billingPeriodOf(venue.createdAt))) return false;
  return (venue.status === 'ACTIVE' && !venue.deactivated) || hadActivity;
}

export interface BillableVenue {
  readonly venueId: string;
  readonly chainId: string;
  /** The monthly fee the next generation will book for this venue+period. */
  readonly monthlyFee: number;
}

/**
 * The billable venue set for a period with each venue's resolved monthly
 * fee (effective-dated chain pricing, one batch lookup). Extracted from
 * `generateDraftFor` so the admin projection computes the SAME set and fees
 * the generation will actually book — the two can never drift.
 */
export async function billableVenuesFor(
  ex: DbExecutor,
  period: string,
): Promise<BillableVenue[]> {
  // Venues that had any activity (a billing item) in the period.
  const active = await ex
    .selectDistinct({ venueId: billingItems.venueId })
    .from(billingItems)
    .where(and(eq(billingItems.period, period), notDeleted(billingItems)));
  const hadActivity = new Set(active.map((r) => r.venueId));

  const liveVenues = await ex
    .select({
      id: venues.id,
      chainId: venues.chainId,
      status: venues.status,
      deactivated: venues.deactivated,
      createdAt: venues.createdAt,
      trialEndsAt: venues.trialEndsAt,
      trialStartedAt: venues.trialStartedAt,
      chainTrialDays: chains.trialDays,
      chainTrialUntil: chains.trialUntil,
    })
    .from(venues)
    .innerJoin(chains, and(eq(venues.chainId, chains.id), notDeleted(chains)))
    .where(notDeleted(venues));

  // Effective-dated pricing: the monthly fee for THIS period resolves
  // through chain_pricing (greatest validFromPeriod <= period, chains
  // columns as fallback) — one batch lookup for every chain involved.
  const pricingByChain = await resolveChainPricingMany(
    ex,
    [...new Set(liveVenues.map((venue) => venue.chainId))],
    period,
  );

  const billable: BillableVenue[] = [];
  for (const venue of liveVenues) {
    // The monthly fee is waived while the trial covers the period — the trial end's
    // BELGRADE CALENDAR DATE is on/after the first day of the NEXT period
    // (the expiry month itself is still charged in full). A venue whose
    // trial has NOT started yet (both markers null) defers to the CHAIN's
    // trial config — nothing is paid while the chain still has a trial
    // covering the period, even before the venue's first publish.
    // `hadActivity` cannot sneak such a pending venue back in: it has never
    // published (both publish paths stamp trialStartedAt/trialEndsAt via
    // startTrialOnFirstPublish before any offer goes live), so it has no
    // reservations and therefore no billing items in the period.
    if (
      monthlyFeeWaivedFor(
        {
          trialEndsAt: venue.trialEndsAt,
          trialStartedAt: venue.trialStartedAt,
        },
        { trialDays: venue.chainTrialDays, trialUntil: venue.chainTrialUntil },
        period,
      )
    ) {
      continue;
    }
    if (!isBillableVenue(venue, period, hadActivity.has(venue.id))) {
      continue;
    }
    const pricing = pricingByChain.get(venue.chainId);
    if (!pricing) {
      // Impossible for a live venue (FK to chains); fail loudly, never
      // book a fee of 0/undefined.
      throw new Error(`no pricing resolved for chain ${venue.chainId}`);
    }
    billable.push({
      venueId: venue.id,
      chainId: venue.chainId,
      monthlyFee: pricing.monthlyFeePerVenue,
    });
  }
  return billable;
}
