import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { RatingCreateRequest, RatingResponse } from '@so/contracts';
import { dailyOffers, ratings, reservations } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { ratingOpen } from '@so/domain';
import { and, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { RatingError } from './rating.errors';

@Injectable()
export class RatingService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RatingService.name);
  }

  /**
   * O14: one rating per COLLECTED reservation, within windowEnd + 48h. The row
   * is an immutable fact — whether it later COUNTS toward the venue average is
   * derived at read time from the reservation's current status, never here.
   */
  async create(
    buyerId: string,
    dto: RatingCreateRequest,
    now: Date = new Date(),
  ): Promise<RatingResponse> {
    // Ownership in the query itself — a foreign reservation is a 404, not 403.
    const [r] = await this.db
      .select({
        id: reservations.id,
        venueId: reservations.venueId,
        status: reservations.status,
        windowEndUtc: dailyOffers.windowEndUtc,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .where(
        and(
          eq(reservations.id, dto.reservationId),
          eq(reservations.buyerId, buyerId),
          notDeleted(reservations),
        ),
      );
    if (!r) throw new NotFoundException();
    // Strictly COLLECTED (swipe or venue confirm) — AUTO_CLOSED is silence,
    // not a confirmed collection, and everything else never had a bag.
    if (r.status !== 'COLLECTED') throw new RatingError('NOT_COLLECTED');
    if (!ratingOpen(r.windowEndUtc, now)) throw new RatingError('CLOSED');

    // Insert-first: the partial unique on reservation_id decides "already
    // rated" atomically (a raw 23505 would abort a wrapping transaction).
    const [created] = await this.db
      .insert(ratings)
      .values({
        reservationId: r.id,
        buyerId,
        venueId: r.venueId,
        stars: dto.stars,
      })
      .onConflictDoNothing()
      .returning({
        reservationId: ratings.reservationId,
        stars: ratings.stars,
      });
    if (!created) throw new RatingError('EXISTS');

    this.logger.info(
      {
        op: 'ratingCreate',
        reservationId: r.id,
        venueId: r.venueId,
        stars: dto.stars,
      },
      'bag rated',
    );
    return created;
  }
}
