import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BuyerReservationResponse } from '@so/contracts';
import {
  chains,
  dailyOffers,
  ratings,
  reservations,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  cancelCutoff,
  collectionDeadline,
  disputeDeadline,
  ratingCutoff,
  ratingOpen,
} from '@so/domain';
import { and, desc, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { StorageService } from '../infra/storage/storage.service';
import { ReservationService } from '../reservation/reservation.service';
import { safeError } from '../infra/safe-error';

@Injectable()
export class BuyerReservationService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reservationSvc: ReservationService,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BuyerReservationService.name);
  }

  /** Reserve a bag (RESERVE). create() enforces O11/ban/sold-out/offer-unavailable. */
  async reserve(
    buyerId: string,
    dailyOfferId: string,
  ): Promise<BuyerReservationResponse> {
    const row = await this.reservationSvc.create({ buyerId, dailyOfferId });
    return this.getOne(row.id);
  }

  private async assertOwn(
    buyerId: string,
    reservationId: string,
  ): Promise<void> {
    const [own] = await this.db
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(
          eq(reservations.id, reservationId),
          eq(reservations.buyerId, buyerId),
          notDeleted(reservations),
        ),
      );
    if (!own) {
      throw new NotFoundException();
    }
  }

  /** Cancel own reservation. Domain decides on-time (restore) vs late (restore + strike). */
  async cancel(
    buyerId: string,
    reservationId: string,
  ): Promise<BuyerReservationResponse> {
    await this.assertOwn(buyerId, reservationId);
    await this.reservationSvc.apply(reservationId, { type: 'CANCEL' });
    return this.getOne(reservationId);
  }

  /** Buyer swipe — server stamps the time; records gps; bills. Idempotent via apply(). */
  async swipe(
    buyerId: string,
    reservationId: string,
    coords: { lat: number; lng: number },
  ): Promise<BuyerReservationResponse> {
    await this.assertOwn(buyerId, reservationId);
    const now = new Date();
    await this.reservationSvc.apply(
      reservationId,
      { type: 'BUYER_SWIPE', at: now, lat: coords.lat, lng: coords.lng },
      now,
    );
    return this.getOne(reservationId);
  }

  /** The buyer's own reservations (newest first), as buyer DTOs. */
  async listMine(buyerId: string): Promise<BuyerReservationResponse[]> {
    const rows = await this.selectDto()
      .where(and(eq(reservations.buyerId, buyerId), notDeleted(reservations)))
      .orderBy(desc(reservations.createdAt));
    return this.toDtos(rows);
  }

  private async getOne(
    reservationId: string,
  ): Promise<BuyerReservationResponse> {
    const rows = await this.selectDto().where(
      and(eq(reservations.id, reservationId), notDeleted(reservations)),
    );
    const [dto] = await this.toDtos(rows);
    if (!dto) {
      throw new NotFoundException();
    }
    return dto;
  }

  /** Shared row shape for the buyer DTO (single source for listMine/getOne). */
  private selectDto() {
    return (
      this.db
        .select({
          id: reservations.id,
          code: reservations.code,
          status: reservations.status,
          collectedVia: reservations.collectedVia,
          swipeAt: reservations.swipeAt,
          noShowMarkedAt: reservations.noShowMarkedAt,
          ratingStars: ratings.stars,
          windowStartUtc: dailyOffers.windowStartUtc,
          windowEndUtc: dailyOffers.windowEndUtc,
          // WHICH bag the buyer reserved — O11 allows a Standard AND a
          // Gurman at the same venue on the same day.
          category: dailyOffers.category,
          price: dailyOffers.price,
          logoKey: chains.logoKey,
          venue: {
            id: venues.id,
            name: venues.name,
            address: venues.address,
            lat: venues.lat,
            lng: venues.lng,
            type: venues.type,
          },
        })
        .from(reservations)
        .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
        .innerJoin(venues, eq(reservations.venueId, venues.id))
        .innerJoin(chains, eq(venues.chainId, chains.id))
        // O14: the buyer's own stars ride along (at most one LIVE rating per
        // reservation — the partial unique keeps this join 1:1).
        .leftJoin(
          ratings,
          and(eq(ratings.reservationId, reservations.id), notDeleted(ratings)),
        )
    );
  }

  /**
   * Rows → DTOs: the cancel deadline crosses the boundary as data (@so/domain
   * cancelCutoff — the app never recomputes the rule), and each DISTINCT chain
   * logo is presigned once; a presign failure degrades that venue to the type
   * glyph, never a 500.
   */
  private async toDtos(
    rows: Awaited<ReturnType<ReturnType<typeof this.selectDto>['execute']>>,
  ): Promise<BuyerReservationResponse[]> {
    const logoUrls = new Map<string, string | null>();
    for (const key of new Set(
      rows.flatMap((row) => (row.logoKey ? [row.logoKey] : [])),
    )) {
      try {
        logoUrls.set(key, (await this.storage.getDownloadUrl(key)).url);
      } catch (error) {
        this.logger.error(
          { op: 'logoPresign', key, error: safeError(error) },
          'chain logo presign failed — reservation card falls back to the type glyph',
        );
        logoUrls.set(key, null);
      }
    }
    const now = new Date();
    return rows.map(
      ({ logoKey, noShowMarkedAt, ratingStars, venue, ...rest }) => ({
        ...rest,
        cancellableUntil: cancelCutoff(rest.windowStartUtc),
        // S2/S3 as data: confirmation stays possible until windowEnd + 60min,
        // then the auto-close cron owns the outcome.
        collectableUntil: collectionDeadline(rest.windowEndUtc),
        // O14 as data: stars once rated; otherwise the rating deadline while a
        // CONFIRMED collection is still inside its 48h window.
        rating: ratingStars ?? null,
        rateableUntil:
          rest.status === 'COLLECTED' &&
          ratingStars == null &&
          ratingOpen(rest.windowEndUtc, now)
            ? ratingCutoff(rest.windowEndUtc)
            : null,
        // S7a as data: the dispute window exists only while the outcome is a
        // NO_SHOW the venue actually marked.
        disputableUntil:
          rest.status === 'NO_SHOW' && noShowMarkedAt
            ? disputeDeadline(noShowMarkedAt)
            : null,
        venue: {
          ...venue,
          logoUrl: logoKey ? (logoUrls.get(logoKey) ?? null) : null,
        },
      }),
    );
  }
}
