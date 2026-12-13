import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ChainPerformanceQuery,
  ChainPerformanceResponse,
  VenuePerformanceTrendResponse,
} from '@so/contracts';
import { dailyOffers, reservations, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  co2eSavedKg,
  deltaPct,
  evaluateChainPerformance,
  previousWindow,
  rateDelta,
  sellThroughRate,
  shiftISO,
  soldCount,
  type VenuePerformanceInput,
  type VenueWindowAggregates,
} from '@so/domain';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';

interface OutcomeRow {
  venueId: string;
  collected: number;
  autoClosed: number;
  noShow: number;
  revenue: number;
}

/**
 * Chain Performance („Performanse", V1.1): per-venue aggregates for the
 * selected window AND the same-length preceding window, computed with SQL
 * GROUP BY (query count independent of chain size — no N+1), then evaluated by
 * the pure @so/domain benchmark/alert engine. Revenue = Σ daily_offers.price
 * over sold (COLLECTED + AUTO_CLOSED) reservations — never published × price.
 * Soft-deleted venues/offers/reservations are excluded (consistent with the
 * admin services). Callers have already proven chain ownership (controller
 * 404s a foreign chain before this service runs).
 */
@Injectable()
export class ChainPerformanceService {
  constructor(@Inject(DB_CLIENT) private readonly db: DbClient) {}

  async get(
    chainId: string,
    query: ChainPerformanceQuery,
  ): Promise<ChainPerformanceResponse> {
    const window = {
      start: query.from,
      end: query.to,
      ...previousWindow(query.from, query.to),
    };

    const [venueRows, current, previous, published, prevPublished, trend] =
      await Promise.all([
        this.db
          .select({ id: venues.id, name: venues.name })
          .from(venues)
          .where(and(eq(venues.chainId, chainId), notDeleted(venues))),
        this.outcomesByVenue(chainId, window.start, window.end),
        this.outcomesByVenue(chainId, window.prevStart, window.prevEnd),
        this.publishedByVenue(chainId, window.start, window.end),
        this.publishedByVenue(chainId, window.prevStart, window.prevEnd),
        this.trendByDay(chainId, window.start, window.end),
      ]);

    const inputs: VenuePerformanceInput[] = venueRows.map((venue) => ({
      venueId: venue.id,
      current: windowFor(venue.id, current, published),
      previous: windowFor(venue.id, previous, prevPublished),
    }));

    const evaluation = evaluateChainPerformance(inputs);
    const evaluationByVenue = new Map(
      evaluation.venues.map((entry) => [entry.venueId, entry]),
    );
    const nameByVenue = new Map(
      venueRows.map((venue) => [venue.id, venue.name]),
    );

    const currentTotals = totalsFor(inputs.map((input) => input.current));
    const previousTotals = totalsFor(inputs.map((input) => input.previous));

    const venuesOut = inputs
      .map((input) => {
        const evaluated = evaluationByVenue.get(input.venueId);
        const sold = soldCount(input.current);
        const prevSold = soldCount(input.previous);
        const prevRate = evaluated?.previousSellThroughRate ?? null;
        return {
          venueId: input.venueId,
          name: nameByVenue.get(input.venueId) ?? '',
          published: input.current.published,
          sold,
          revenue: input.current.revenue,
          sellThroughRate: evaluated?.sellThroughRate ?? null,
          noShowRate: evaluated?.noShowRate ?? null,
          diffFromChainPp: evaluated?.diffFromChainPp ?? null,
          status: evaluated?.status ?? null,
          previous: {
            published: input.previous.published,
            sold: prevSold,
            revenue: input.previous.revenue,
            sellThroughRate: prevRate,
          },
          deltas: {
            sold: deltaPct(sold, prevSold),
            revenue: deltaPct(input.current.revenue, input.previous.revenue),
            sellThroughPp: rateDelta(
              evaluated?.sellThroughRate ?? null,
              prevRate,
            ),
          },
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'sr'));

    return {
      window,
      totals: {
        ...currentTotals,
        co2eSavedKg: co2eSavedKg(currentTotals.sold),
        previous: previousTotals,
        deltas: {
          sold: deltaPct(currentTotals.sold, previousTotals.sold),
          revenue: deltaPct(currentTotals.revenue, previousTotals.revenue),
          sellThroughPp: rateDelta(
            currentTotals.sellThroughRate,
            previousTotals.sellThroughRate,
          ),
        },
      },
      locations: {
        active: [...published.values()].filter((value) => value > 0).length,
        total: venueRows.length,
      },
      venues: venuesOut,
      alerts: evaluation.alerts.map((alert) => ({
        kind: alert.kind,
        venueId: alert.venueId,
        venueName: nameByVenue.get(alert.venueId) ?? '',
        severity: alert.severity,
        value: alert.value,
        current: alert.current,
        baseline: alert.baseline,
      })),
      trend,
    };
  }

  /** Drawer read: venue must belong to the chain (checked in the query → 404). */
  async venueTrend(
    chainId: string,
    venueId: string,
    query: ChainPerformanceQuery,
  ): Promise<VenuePerformanceTrendResponse> {
    const [venue] = await this.db
      .select({ id: venues.id })
      .from(venues)
      .where(
        and(
          eq(venues.id, venueId),
          eq(venues.chainId, chainId),
          notDeleted(venues),
        ),
      );
    if (!venue) throw new NotFoundException();
    return {
      trend: await this.trendByDay(chainId, query.from, query.to, venueId),
    };
  }

  /** One grouped pass per window: outcome trio + sold revenue per venue. */
  private async outcomesByVenue(
    chainId: string,
    start: string,
    end: string,
  ): Promise<Map<string, OutcomeRow>> {
    const rows = await this.db
      .select({
        venueId: reservations.venueId,
        collected: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED')::int`,
        autoClosed: sql<number>`count(*) filter (where ${reservations.status} = 'AUTO_CLOSED')::int`,
        noShow: sql<number>`count(*) filter (where ${reservations.status} = 'NO_SHOW')::int`,
        revenue: sql<number>`coalesce(sum(${dailyOffers.price}) filter (where ${reservations.status} in ('COLLECTED', 'AUTO_CLOSED')), 0)::int`,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(
        and(
          eq(venues.chainId, chainId),
          notDeleted(venues),
          notDeleted(dailyOffers),
          notDeleted(reservations),
          gte(reservations.date, start),
          lte(reservations.date, end),
        ),
      )
      .groupBy(reservations.venueId);
    return new Map(rows.map((row) => [row.venueId, row]));
  }

  private async publishedByVenue(
    chainId: string,
    start: string,
    end: string,
  ): Promise<Map<string, number>> {
    const rows = await this.db
      .select({
        venueId: dailyOffers.venueId,
        published: sql<number>`coalesce(sum(${dailyOffers.bagCountTotal}), 0)::int`,
      })
      .from(dailyOffers)
      .innerJoin(venues, eq(dailyOffers.venueId, venues.id))
      .where(
        and(
          eq(venues.chainId, chainId),
          notDeleted(venues),
          notDeleted(dailyOffers),
          gte(dailyOffers.date, start),
          lte(dailyOffers.date, end),
        ),
      )
      .groupBy(dailyOffers.venueId);
    return new Map(rows.map((row) => [row.venueId, row.published]));
  }

  /** Per-day published + sold + revenue (chain-wide, or one venue), zero-filled. */
  private async trendByDay(
    chainId: string,
    start: string,
    end: string,
    venueId?: string,
  ): Promise<ChainPerformanceResponse['trend']> {
    const [soldRows, publishedRows] = await Promise.all([
      this.db
        .select({
          date: reservations.date,
          sold: sql<number>`count(*) filter (where ${reservations.status} in ('COLLECTED', 'AUTO_CLOSED'))::int`,
          revenue: sql<number>`coalesce(sum(${dailyOffers.price}) filter (where ${reservations.status} in ('COLLECTED', 'AUTO_CLOSED')), 0)::int`,
        })
        .from(reservations)
        .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
        .innerJoin(venues, eq(reservations.venueId, venues.id))
        .where(
          and(
            eq(venues.chainId, chainId),
            notDeleted(venues),
            notDeleted(dailyOffers),
            notDeleted(reservations),
            gte(reservations.date, start),
            lte(reservations.date, end),
            venueId === undefined
              ? undefined
              : eq(reservations.venueId, venueId),
          ),
        )
        .groupBy(reservations.date),
      this.db
        .select({
          date: dailyOffers.date,
          published: sql<number>`coalesce(sum(${dailyOffers.bagCountTotal}), 0)::int`,
        })
        .from(dailyOffers)
        .innerJoin(venues, eq(dailyOffers.venueId, venues.id))
        .where(
          and(
            eq(venues.chainId, chainId),
            notDeleted(venues),
            notDeleted(dailyOffers),
            gte(dailyOffers.date, start),
            lte(dailyOffers.date, end),
            venueId === undefined
              ? undefined
              : eq(dailyOffers.venueId, venueId),
          ),
        )
        .groupBy(dailyOffers.date),
    ]);

    const sold = new Map(soldRows.map((row) => [row.date, row]));
    const published = new Map(
      publishedRows.map((row) => [row.date, row.published]),
    );
    const days: ChainPerformanceResponse['trend'] = [];
    for (let date = start; date <= end; date = shiftISO(date, 1)) {
      days.push({
        date,
        published: published.get(date) ?? 0,
        sold: sold.get(date)?.sold ?? 0,
        revenue: sold.get(date)?.revenue ?? 0,
      });
    }
    return days;
  }
}

function windowFor(
  venueId: string,
  outcomes: Map<string, OutcomeRow>,
  published: Map<string, number>,
): VenueWindowAggregates {
  const outcome = outcomes.get(venueId);
  return {
    collected: outcome?.collected ?? 0,
    autoClosed: outcome?.autoClosed ?? 0,
    noShow: outcome?.noShow ?? 0,
    revenue: outcome?.revenue ?? 0,
    published: published.get(venueId) ?? 0,
  };
}

function totalsFor(windows: readonly VenueWindowAggregates[]): {
  published: number;
  sold: number;
  revenue: number;
  sellThroughRate: number | null;
} {
  const published = windows.reduce((sum, entry) => sum + entry.published, 0);
  const sold = windows.reduce((sum, entry) => sum + soldCount(entry), 0);
  const revenue = windows.reduce((sum, entry) => sum + entry.revenue, 0);
  return {
    published,
    sold,
    revenue,
    sellThroughRate: sellThroughRate(sold, published),
  };
}
