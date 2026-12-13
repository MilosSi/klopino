import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { OverviewQuery, OverviewResponse } from '@so/contracts';
import { billingItems, dailyOffers, reservations, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  attentionSignals,
  belgradeDateISO,
  co2eSavedKg,
  deltaPct,
  noShowRate,
  pickupRate,
  previousWindow,
  rateDelta,
  sellThroughRate,
  shiftISO,
  soldCount,
  weekdayAverages,
  type OutcomeCounts,
} from '@so/domain';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { accessibleVenueIds } from '../staff/access';

const WEEKDAY_WINDOW_DAYS = 28;

interface WindowAggregates extends OutcomeCounts {
  readonly revenue: number;
  readonly perVenue: Map<string, OutcomeCounts>;
}

/**
 * The manager dashboard's single read : KPIs over ONE from–to
 * range, always compared with the same number of days immediately before it
 * (never one day vs a whole month); per-day trend for that range; fixed
 * 4-week weekday averages; today's live per-venue table; and "Traži pažnju"
 * signals — all scoped to the caller's accessible venues. Outcome math lives
 * in @so/domain; here we only fetch and count rows.
 */
@Injectable()
export class OverviewService {
  constructor(@Inject(DB_CLIENT) private readonly db: DbClient) {}

  async get(
    userId: string,
    query: OverviewQuery,
    now: Date = new Date(),
  ): Promise<OverviewResponse> {
    const ids = await accessibleVenueIds(this.db, userId);
    if (query.venueId && !ids.includes(query.venueId)) {
      throw new NotFoundException();
    }
    const scope = query.venueId ? [query.venueId] : ids;
    const today = belgradeDateISO(now);
    const window = {
      start: query.from,
      end: query.to,
      ...previousWindow(query.from, query.to),
    };

    if (scope.length === 0) {
      return {
        bagsSold: 0,
        bagsPublished: 0,
        revenue: 0,
        pickupRate: null,
        noShowRate: null,
        sellThroughRate: null,
        co2eSavedKg: 0,
        deltas: {
          bagsSold: null,
          revenue: null,
          pickupRate: null,
          noShowRate: null,
          sellThroughRate: null,
        },
        previous: {
          bagsSold: 0,
          revenue: 0,
          pickupRate: null,
          noShowRate: null,
          sellThroughRate: null,
        },
        weekdayAverages: [0, 0, 0, 0, 0, 0, 0],
        window,
        platformFeeMonth: { total: 0, bagFees: 0, monthlyFees: 0 },
        attention: [],
        trend: this.emptyTrend(window.start, window.end),
        venuesToday: [],
      };
    }

    const [
      current,
      previous,
      published,
      prevPublished,
      trend,
      weekdaySeries,
      fees,
      venuesToday,
    ] = await Promise.all([
      this.aggregates(scope, window.start, window.end),
      this.aggregates(scope, window.prevStart, window.prevEnd),
      this.publishedTotal(scope, window.start, window.end),
      this.publishedTotal(scope, window.prevStart, window.prevEnd),
      this.trend(scope, window.start, window.end),
      // Weekday panel: fixed last 4 full weeks, independent of the filter.
      this.trend(scope, shiftISO(today, -(WEEKDAY_WINDOW_DAYS - 1)), today),
      this.platformFeeMonth(scope, today.slice(0, 7)),
      this.venuesToday(scope, today),
    ]);

    const sold = soldCount(current);
    const prevSold = soldCount(previous);
    return {
      bagsSold: sold,
      bagsPublished: published,
      revenue: current.revenue,
      pickupRate: pickupRate(current),
      noShowRate: noShowRate(current),
      sellThroughRate: sellThroughRate(sold, published),
      co2eSavedKg: co2eSavedKg(sold),
      deltas: {
        bagsSold: deltaPct(sold, prevSold),
        revenue: deltaPct(current.revenue, previous.revenue),
        pickupRate: rateDelta(pickupRate(current), pickupRate(previous)),
        noShowRate: rateDelta(noShowRate(current), noShowRate(previous)),
        sellThroughRate: rateDelta(
          sellThroughRate(sold, published),
          sellThroughRate(prevSold, prevPublished),
        ),
      },
      previous: {
        bagsSold: prevSold,
        revenue: previous.revenue,
        pickupRate: pickupRate(previous),
        noShowRate: noShowRate(previous),
        sellThroughRate: sellThroughRate(prevSold, prevPublished),
      },
      weekdayAverages: weekdayAverages(weekdaySeries),
      window,
      platformFeeMonth: fees,
      attention: attentionSignals(
        venuesToday.map((venue) => ({
          venueId: venue.venueId,
          name: venue.name,
          publishedToday: venue.published,
          remainingToday: venue.remaining,
          outcomes: current.perVenue.get(venue.venueId) ?? {
            collected: 0,
            autoClosed: 0,
            noShow: 0,
          },
        })),
      ),
      trend,
      venuesToday,
    };
  }

  private async aggregates(
    scope: string[],
    start: string,
    end: string,
  ): Promise<WindowAggregates> {
    const rows = await this.db
      .select({
        venueId: reservations.venueId,
        status: reservations.status,
        price: dailyOffers.price,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .where(
        and(
          inArray(reservations.venueId, scope),
          gte(reservations.date, start),
          lte(reservations.date, end),
          inArray(reservations.status, ['COLLECTED', 'AUTO_CLOSED', 'NO_SHOW']),
        ),
      );

    let collected = 0;
    let autoClosed = 0;
    let noShow = 0;
    let revenue = 0;
    const perVenue = new Map<
      string,
      { collected: number; autoClosed: number; noShow: number }
    >();
    for (const row of rows) {
      const venue = perVenue.get(row.venueId) ?? {
        collected: 0,
        autoClosed: 0,
        noShow: 0,
      };
      if (row.status === 'NO_SHOW') {
        noShow += 1;
        venue.noShow += 1;
      } else {
        if (row.status === 'COLLECTED') {
          collected += 1;
          venue.collected += 1;
        } else {
          autoClosed += 1;
          venue.autoClosed += 1;
        }
        revenue += row.price;
      }
      perVenue.set(row.venueId, venue);
    }
    return { collected, autoClosed, noShow, revenue, perVenue };
  }

  /** Sum of offer totals (bags put on sale) in the window. */
  private async publishedTotal(
    scope: string[],
    start: string,
    end: string,
  ): Promise<number> {
    const rows = await this.db
      .select({ bagCountTotal: dailyOffers.bagCountTotal })
      .from(dailyOffers)
      .where(
        and(
          inArray(dailyOffers.venueId, scope),
          gte(dailyOffers.date, start),
          lte(dailyOffers.date, end),
          notDeleted(dailyOffers),
        ),
      );
    return rows.reduce((sum, row) => sum + row.bagCountTotal, 0);
  }

  /** Net platform fees booked for the given YYYY-MM (billing items). */
  private async platformFeeMonth(
    scope: string[],
    period: string,
  ): Promise<{ total: number; bagFees: number; monthlyFees: number }> {
    const rows = await this.db
      .select({ type: billingItems.type, amount: billingItems.amount })
      .from(billingItems)
      .where(
        and(
          inArray(billingItems.venueId, scope),
          eq(billingItems.period, period),
          notDeleted(billingItems),
        ),
      );
    let bagFees = 0;
    let monthlyFees = 0;
    for (const row of rows) {
      if (row.type === 'MONTHLY_FEE') monthlyFees += row.amount;
      // BAG_FEE + DISPUTE_CORRECTION (+ its negative
      // DISPUTE_CORRECTION_REVERSAL on an override) net out.
      else bagFees += row.amount;
    }
    return { total: bagFees + monthlyFees, bagFees, monthlyFees };
  }

  /** Sold + revenue per day over the given range (the chart follows the filter). */
  private async trend(
    scope: string[],
    start: string,
    end: string,
  ): Promise<{ date: string; bagsSold: number; revenue: number }[]> {
    const rows = await this.db
      .select({ date: reservations.date, price: dailyOffers.price })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .where(
        and(
          inArray(reservations.venueId, scope),
          gte(reservations.date, start),
          lte(reservations.date, end),
          inArray(reservations.status, ['COLLECTED', 'AUTO_CLOSED']),
        ),
      );

    const byDate = new Map<string, { bagsSold: number; revenue: number }>();
    for (const row of rows) {
      const day = byDate.get(row.date) ?? { bagsSold: 0, revenue: 0 };
      day.bagsSold += 1;
      day.revenue += row.price;
      byDate.set(row.date, day);
    }
    return this.emptyTrend(start, end).map((day) => ({
      date: day.date,
      bagsSold: byDate.get(day.date)?.bagsSold ?? 0,
      revenue: byDate.get(day.date)?.revenue ?? 0,
    }));
  }

  private emptyTrend(
    start: string,
    end: string,
  ): { date: string; bagsSold: number; revenue: number }[] {
    const days: { date: string; bagsSold: number; revenue: number }[] = [];
    for (let date = start; date <= end; date = shiftISO(date, 1)) {
      days.push({ date, bagsSold: 0, revenue: 0 });
    }
    return days;
  }

  private async venuesToday(
    scope: string[],
    today: string,
  ): Promise<OverviewResponse['venuesToday']> {
    const [venueRows, offerRows, reservationRows] = await Promise.all([
      this.db
        .select({ id: venues.id, name: venues.name })
        .from(venues)
        .where(and(inArray(venues.id, scope), notDeleted(venues))),
      // A venue's day is ALL its categories — sum them in SQL (a per-row
      // map would keep one category's counts and contradict the venue-wide
      // reservation counts below).
      this.db
        .select({
          venueId: dailyOffers.venueId,
          published: sql<number>`coalesce(sum(${dailyOffers.bagCountTotal}), 0)::int`,
          remaining: sql<number>`coalesce(sum(${dailyOffers.bagCountRemaining}), 0)::int`,
        })
        .from(dailyOffers)
        .where(
          and(
            inArray(dailyOffers.venueId, scope),
            eq(dailyOffers.date, today),
            notDeleted(dailyOffers),
          ),
        )
        .groupBy(dailyOffers.venueId),
      this.db
        .select({ venueId: reservations.venueId, status: reservations.status })
        .from(reservations)
        .where(
          and(
            inArray(reservations.venueId, scope),
            eq(reservations.date, today),
          ),
        ),
    ]);

    const offers = new Map(
      offerRows.map((row) => [
        row.venueId,
        { published: row.published, remaining: row.remaining },
      ]),
    );
    const counts = new Map<
      string,
      { reserved: number; collected: number; noShow: number }
    >();
    for (const row of reservationRows) {
      const entry = counts.get(row.venueId) ?? {
        reserved: 0,
        collected: 0,
        noShow: 0,
      };
      if (row.status === 'RESERVED') entry.reserved += 1;
      else if (row.status === 'COLLECTED' || row.status === 'AUTO_CLOSED')
        entry.collected += 1;
      else if (row.status === 'NO_SHOW') entry.noShow += 1;
      counts.set(row.venueId, entry);
    }

    return venueRows
      .map((venue) => ({
        venueId: venue.id,
        name: venue.name,
        published: offers.get(venue.id)?.published ?? 0,
        remaining: offers.get(venue.id)?.remaining ?? 0,
        ...(counts.get(venue.id) ?? { reserved: 0, collected: 0, noShow: 0 }),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'sr'));
  }
}
