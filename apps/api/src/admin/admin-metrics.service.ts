import { Inject, Injectable } from '@nestjs/common';
import type { AdminMetricsResponse, AdminVenueMetrics } from '@so/contracts';
import { chains, disputes, ratings, reservations, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  PROVEN_FALSE_DISPUTE_STATUSES,
  VENUE_CANCEL_REASONS,
  isVenueRedFlag,
  noShowRate,
  reliabilityScore,
  soldCount,
  type VenueCancelReason,
} from '@so/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';

/**
 * The anti-fraud numbers, computed in FOUR grouped queries (never
 * per venue) and composed through the domain rules. The endpoint only ranks
 * suspicion; every consequence (mystery shopping, suspension, raskid) is a
 * human decision made elsewhere.
 */
@Injectable()
export class AdminMetricsService {
  constructor(@Inject(DB_CLIENT) private readonly db: DbClient) {}

  async metrics(): Promise<AdminMetricsResponse> {
    const venueRows = await this.db
      .select({
        venueId: venues.id,
        name: venues.name,
        status: venues.status,
        chainName: chains.name,
      })
      .from(venues)
      .innerJoin(chains, eq(venues.chainId, chains.id))
      .where(notDeleted(venues));
    if (venueRows.length === 0) {
      return { networkNoShowRate: null, redFlagCount: 0, venues: [] };
    }
    const venueIds = venueRows.map((row) => row.venueId);

    // Outcomes + per-reason venue cancels in one grouped pass.
    const reasonColumns = Object.fromEntries(
      VENUE_CANCEL_REASONS.map((reason) => [
        `cancel_${reason}`,
        sql<number>`count(*) filter (where ${reservations.status} = 'CANCELLED_BY_VENUE' and ${reservations.cancellationReason} = ${reason})::int`,
      ]),
    );
    const outcomeAgg = await this.db
      .select({
        venueId: reservations.venueId,
        collected: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED')::int`,
        autoClosed: sql<number>`count(*) filter (where ${reservations.status} = 'AUTO_CLOSED')::int`,
        noShow: sql<number>`count(*) filter (where ${reservations.status} = 'NO_SHOW')::int`,
        ...reasonColumns,
      })
      .from(reservations)
      .where(
        and(inArray(reservations.venueId, venueIds), notDeleted(reservations)),
      )
      .groupBy(reservations.venueId);
    const outcomesByVenue = new Map(
      outcomeAgg.map((row) => [row.venueId, row]),
    );

    const disputeAgg = await this.db
      .select({
        venueId: reservations.venueId,
        open: sql<number>`count(*) filter (where ${disputes.status} = 'OPEN')::int`,
        provenFalse: sql<number>`count(*) filter (where ${inArray(disputes.status, [...PROVEN_FALSE_DISPUTE_STATUSES])})::int`,
        venueFavour: sql<number>`count(*) filter (where ${disputes.status} = 'RESOLVED_VENUE')::int`,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(and(inArray(reservations.venueId, venueIds), notDeleted(disputes)))
      .groupBy(reservations.venueId);
    const disputesByVenue = new Map(
      disputeAgg.map((row) => [row.venueId, row]),
    );

    // O14 internal view: VALID ratings only, no public >=20 threshold.
    const ratingAgg = await this.db
      .select({
        venueId: ratings.venueId,
        avg: sql<number>`avg(${ratings.stars})::float`,
        count: sql<number>`count(*)::int`,
      })
      .from(ratings)
      .innerJoin(reservations, eq(ratings.reservationId, reservations.id))
      .where(
        and(
          inArray(ratings.venueId, venueIds),
          notDeleted(ratings),
          notDeleted(reservations),
          eq(reservations.status, 'COLLECTED'),
        ),
      )
      .groupBy(ratings.venueId);
    const ratingByVenue = new Map(ratingAgg.map((row) => [row.venueId, row]));

    let networkNoShow = 0;
    let networkTerminal = 0;
    const rows: AdminVenueMetrics[] = venueRows.map((venue) => {
      const outcome = outcomesByVenue.get(venue.venueId);
      const counts = {
        collected: outcome?.collected ?? 0,
        autoClosed: outcome?.autoClosed ?? 0,
        noShow: outcome?.noShow ?? 0,
      };
      const terminal = soldCount(counts) + counts.noShow;
      networkNoShow += counts.noShow;
      networkTerminal += terminal;

      const countsByReason: Partial<Record<VenueCancelReason, number>> = {};
      for (const reason of VENUE_CANCEL_REASONS) {
        const raw = outcome
          ? (outcome as unknown as Record<string, number>)[`cancel_${reason}`]
          : 0;
        countsByReason[reason] = raw ?? 0;
      }

      const rate = noShowRate(counts);
      const score = reliabilityScore(countsByReason, terminal);
      const venueCancelCount = VENUE_CANCEL_REASONS.reduce(
        (sum, reason) => sum + (countsByReason[reason] ?? 0),
        0,
      );
      const dispute = disputesByVenue.get(venue.venueId);
      const rating = ratingByVenue.get(venue.venueId);
      return {
        venueId: venue.venueId,
        name: venue.name,
        chainName: venue.chainName,
        status: venue.status,
        soldTotal: soldCount(counts),
        noShowCount: counts.noShow,
        noShowRate: rate,
        // Composite rule (domain): no-show > 25% OR reliability > 0.5 OR an
        // all-cancellations venue (score null, cancels > 0) — ported from the
        // removed /admin/venues?flagged filter so nothing evades the flag.
        redFlag: isVenueRedFlag({
          noShowRate: rate,
          reliabilityScore: score,
          venueCancelCount,
        }),
        disputesOpen: dispute?.open ?? 0,
        disputesProvenFalse: dispute?.provenFalse ?? 0,
        disputesVenueFavour: dispute?.venueFavour ?? 0,
        reliabilityScore: score,
        rating: rating
          ? { avg: Math.round(rating.avg * 10) / 10, count: rating.count }
          : null,
      };
    });

    // Worst first: flags, then rate desc, no-data last, name as tiebreak.
    rows.sort((a, b) => {
      if (a.redFlag !== b.redFlag) return a.redFlag ? -1 : 1;
      const rateA = a.noShowRate ?? -1;
      const rateB = b.noShowRate ?? -1;
      if (rateA !== rateB) return rateB - rateA;
      return a.name.localeCompare(b.name, 'sr');
    });

    return {
      networkNoShowRate:
        networkTerminal === 0 ? null : networkNoShow / networkTerminal,
      redFlagCount: rows.filter((row) => row.redFlag).length,
      venues: rows,
    };
  }
}
