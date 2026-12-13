import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { VenueReservationResponse } from '@so/contracts';
import { buyers, dailyOffers, reservations } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  belgradeDateISO,
  noShowDeadline,
  type VenueCancelReason,
} from '@so/domain';
import { and, eq, inArray, like } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { maskPhone } from '../common/mask-phone';
import { ReservationService } from '../reservation/reservation.service';
import { accessibleVenueIds } from '../staff/access';

export interface ReservationFilters {
  readonly date?: string;
  readonly code?: string;
  readonly phoneSuffix?: string;
}

@Injectable()
export class VenueReservationService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reservations: ReservationService,
  ) {}

  /** Today-screen list for a venue the caller may access (else 404), with optional code/phone filters. */
  async listForVenue(
    venueId: string,
    userId: string,
    filters: ReservationFilters,
    now: Date = new Date(),
  ): Promise<VenueReservationResponse[]> {
    const ids = await accessibleVenueIds(this.db, userId);
    if (!ids.includes(venueId)) {
      throw new NotFoundException();
    }
    const date = filters.date ?? belgradeDateISO(now);
    const where = [
      eq(reservations.venueId, venueId),
      eq(reservations.date, date),
    ];
    if (filters.code) where.push(eq(reservations.code, filters.code));
    if (filters.phoneSuffix)
      where.push(like(buyers.phone, `%${filters.phoneSuffix}`));

    const rows = await this.db
      .select({
        id: reservations.id,
        code: reservations.code,
        status: reservations.status,
        collectedVia: reservations.collectedVia,
        swipeAt: reservations.swipeAt,
        createdAt: reservations.createdAt,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        // The kasa shows which category bag to hand over and what to
        // ring up; the day view groups counts per offer.
        dailyOfferId: dailyOffers.id,
        category: dailyOffers.category,
        price: dailyOffers.price,
        buyerName: buyers.name,
        buyerPhone: buyers.phone,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(
        buyers,
        and(eq(reservations.buyerId, buyers.id), notDeleted(buyers)),
      )
      .where(and(...where));
    return rows.map(withBuyerAndDeadline);
  }

  /** Confirm a pickup for a reservation in the caller's scope (else 404). Idempotent via apply(). */
  async confirm(
    reservationId: string,
    userId: string,
    collectedVia: 'VENUE_CODE' | 'PHONE_LOOKUP',
  ): Promise<VenueReservationResponse> {
    await this.assertInScope(reservationId, userId);
    await this.reservations.apply(reservationId, {
      type: 'VENUE_CONFIRM',
      via: collectedVia,
    });
    return this.getOne(reservationId);
  }

  /** Mark no-show for a reservation in the caller's scope (else 404). Idempotent via apply(). */
  async noShow(
    reservationId: string,
    userId: string,
  ): Promise<VenueReservationResponse> {
    await this.assertInScope(reservationId, userId);
    await this.reservations.apply(reservationId, { type: 'VENUE_NO_SHOW' });
    return this.getOne(reservationId);
  }

  /**
   * Venue cancels a single RESERVED reservation, scoped to the caller
   * (else 404). No-fault: the bag returns to the pool, no strike, no billing.
   * Idempotent via apply() — a retry with a different reason never overwrites
   * the original reason/note.
   */
  async venueCancel(
    reservationId: string,
    userId: string,
    reason: VenueCancelReason,
    note?: string,
  ): Promise<VenueReservationResponse> {
    await this.assertInScope(reservationId, userId);
    await this.reservations.apply(reservationId, {
      type: 'VENUE_CANCEL',
      reason,
      note,
    });
    return this.getOne(reservationId);
  }

  private async assertInScope(
    reservationId: string,
    userId: string,
  ): Promise<void> {
    const ids = await accessibleVenueIds(this.db, userId);
    const found = ids.length
      ? await this.db
          .select({ id: reservations.id })
          .from(reservations)
          .where(
            and(
              eq(reservations.id, reservationId),
              inArray(reservations.venueId, ids),
            ),
          )
      : [];
    if (found.length === 0) {
      throw new NotFoundException();
    }
  }

  private async getOne(
    reservationId: string,
  ): Promise<VenueReservationResponse> {
    const [row] = await this.db
      .select({
        id: reservations.id,
        code: reservations.code,
        status: reservations.status,
        collectedVia: reservations.collectedVia,
        swipeAt: reservations.swipeAt,
        createdAt: reservations.createdAt,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        // The kasa shows which category bag to hand over and what to
        // ring up; the day view groups counts per offer.
        dailyOfferId: dailyOffers.id,
        category: dailyOffers.category,
        price: dailyOffers.price,
        buyerName: buyers.name,
        buyerPhone: buyers.phone,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(
        buyers,
        and(eq(reservations.buyerId, buyers.id), notDeleted(buyers)),
      )
      .where(eq(reservations.id, reservationId));
    if (!row) throw new NotFoundException();
    return withBuyerAndDeadline(row);
  }
}

/**
 * The countdown target crosses the API as data (the web never recomputes it),
 * and the buyer's full phone is masked here so it never leaves the server.
 */
function withBuyerAndDeadline<
  T extends { windowEndUtc: Date; buyerName: string; buyerPhone: string },
>(
  row: T,
): Omit<T, 'buyerPhone'> & {
  noShowDeadlineUtc: Date;
  buyerPhoneMasked: string;
} {
  const { buyerPhone, ...rest } = row;
  return {
    ...rest,
    noShowDeadlineUtc: noShowDeadline(row.windowEndUtc),
    buyerPhoneMasked: maskPhone(buyerPhone),
  };
}
