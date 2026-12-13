import { Inject, Injectable } from '@nestjs/common';
import type { BuyerOfferResponse, VenueType } from '@so/contracts';
import {
  chains,
  dailyOffers,
  ratings,
  reservations,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  BAG_CATEGORIES,
  RATING_PUBLIC_MIN,
  belgradeDateISO,
  cancelCutoff,
  isReliableVenue,
  reliableWindowStart,
} from '@so/domain';
import { and, asc, eq, gt, inArray, notInArray, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { StorageService } from '../infra/storage/storage.service';
import { safeError } from '../infra/safe-error';

@Injectable()
export class BuyerOfferService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BuyerOfferService.name);
  }

  /** Today's PUBLISHED offers as buyer cards grouped PER VENUE, optional type filter. */
  async browse(
    filters: { type?: VenueType },
    now: Date = new Date(),
  ): Promise<BuyerOfferResponse[]> {
    const date = belgradeDateISO(now);
    const where = [
      eq(dailyOffers.date, date),
      eq(dailyOffers.status, 'PUBLISHED'),
      notDeleted(dailyOffers),
      notDeleted(venues),
      // Serve-gate parity: a venue SUSPENDED/TERMINATED mid-day still has a
      // PUBLISHED offer row — it must vanish from browse the moment it stops
      // serving (reserve would 403 anyway; the listing must agree).
      notInArray(venues.status, ['SUSPENDED', 'TERMINATED']),
      // S8 parity with the reserve guard (@so/domain reserveOpen): a bag stays
      // on offer until the END of its pickup window, then leaves the listing.
      gt(dailyOffers.windowEndUtc, now),
    ];
    if (filters.type) where.push(eq(venues.type, filters.type));

    const rows = await this.db
      .select({
        dailyOfferId: dailyOffers.id,
        date: dailyOffers.date,
        category: dailyOffers.category,
        bagCountRemaining: dailyOffers.bagCountRemaining,
        price: dailyOffers.price,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        logoKey: chains.logoKey,
        venue: {
          id: venues.id,
          name: venues.name,
          address: venues.address,
          lat: venues.lat,
          lng: venues.lng,
          type: venues.type,
          bagDescription: venues.bagDescription,
        },
      })
      .from(dailyOffers)
      .innerJoin(venues, eq(dailyOffers.venueId, venues.id))
      .innerJoin(chains, eq(venues.chainId, chains.id))
      .where(and(...where))
      // Deterministic no-location fallback: soonest-expiring window first
      // (urgency order). The app re-sorts by distance once it has a location.
      .orderBy(asc(dailyOffers.windowEndUtc));

    const venueIds = [...new Set(rows.map((row) => row.venue.id))];
    const ratingByVenue = new Map<string, { avg: number; count: number }>();
    const reliableByVenue = new Map<string, boolean>();
    if (venueIds.length > 0) {
      // O14: only VALID ratings count — validity is the reservation's CURRENT
      // status (a no-show mark silently drops a rating, a dispute won by the
      // buyer silently restores it). One grouped query, never per-card.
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
      for (const agg of ratingAgg) {
        if (agg.count >= RATING_PUBLIC_MIN) {
          ratingByVenue.set(agg.venueId, {
            avg: Math.round(agg.avg * 10) / 10,
            count: agg.count,
          });
        }
      }

      // O15: badge inputs — lifetime collected + the rolling-window outcomes.
      // Window membership by offer DAY (reservations.date): outcomes belong to
      // the day the bag was for; no terminal timestamp exists across paths.
      const windowStartDate = belgradeDateISO(reliableWindowStart(now));
      const outcomeAgg = await this.db
        .select({
          venueId: reservations.venueId,
          collectedTotal: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED')::int`,
          windowCollected: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED' and ${reservations.date} >= ${windowStartDate})::int`,
          windowVenueCancelled: sql<number>`count(*) filter (where ${reservations.status} = 'CANCELLED_BY_VENUE' and ${reservations.date} >= ${windowStartDate})::int`,
        })
        .from(reservations)
        .where(
          and(
            inArray(reservations.venueId, venueIds),
            notDeleted(reservations),
          ),
        )
        .groupBy(reservations.venueId);
      for (const agg of outcomeAgg) {
        reliableByVenue.set(agg.venueId, isReliableVenue(agg));
      }
    }

    // Presign each DISTINCT chain logo once (a chain's venues share the key);
    // a presign failure renders that card with the type glyph, never a 500.
    const logoUrls = new Map<string, string | null>();
    for (const key of new Set(
      rows.flatMap((row) => (row.logoKey ? [row.logoKey] : [])),
    )) {
      try {
        logoUrls.set(key, (await this.storage.getDownloadUrl(key)).url);
      } catch (error) {
        this.logger.error(
          { op: 'logoPresign', key, error: safeError(error) },
          'chain logo presign failed — card falls back to the type glyph',
        );
        logoUrls.set(key, null);
      }
    }

    // ONE card per venue — its category lines grouped in ladder order.
    // First-seen order preserves the windowEnd urgency sort (all lines of a
    // venue's day share the same window by construction — same template head).
    const groups = new Map<string, BuyerOfferResponse>();
    for (const { logoKey, venue, ...offer } of rows) {
      const line = {
        dailyOfferId: offer.dailyOfferId,
        category: offer.category,
        price: offer.price,
        bagCountRemaining: offer.bagCountRemaining,
      };
      const existing = groups.get(venue.id);
      if (existing) {
        existing.offers.push(line);
        continue;
      }
      groups.set(venue.id, {
        date: offer.date,
        priceFrom: offer.price,
        windowStartUtc: offer.windowStartUtc,
        windowEndUtc: offer.windowEndUtc,
        // The rule (windowStart − 2h) crosses as data — shown pre-reserve.
        cancellableUntil: cancelCutoff(offer.windowStartUtc),
        offers: [line],
        venue: {
          ...venue,
          logoUrl: logoKey ? (logoUrls.get(logoKey) ?? null) : null,
          rating: ratingByVenue.get(venue.id) ?? null,
          reliable: reliableByVenue.get(venue.id) ?? false,
        },
      });
    }
    for (const group of groups.values()) {
      group.offers.sort(
        (a, b) =>
          BAG_CATEGORIES.indexOf(a.category) -
          BAG_CATEGORIES.indexOf(b.category),
      );
      // The card's „od X RSD" must not advertise a sold-out price: min over the
      // LIVE lines; all-sold-out falls back to min over everything.
      const live = group.offers.filter((line) => line.bagCountRemaining > 0);
      group.priceFrom = Math.min(
        ...(live.length > 0 ? live : group.offers).map((line) => line.price),
      );
    }
    return [...groups.values()];
  }
}
