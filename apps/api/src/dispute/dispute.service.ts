import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BuyerDisputeResponse,
  DisputeOpenRequest,
  UploadTargetResponse,
  UploadUrlRequest,
} from '@so/contracts';
import { dailyOffers, disputes, reservations, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { disputeDeadline, swipeProvesPresence } from '@so/domain';
import { and, desc, eq } from 'drizzle-orm';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { inTransaction } from '../db/transaction';
import { StorageService } from '../infra/storage/storage.service';
import { ReservationService } from '../reservation/reservation.service';
import { DISPUTE_PHOTO_CONSTRAINTS } from './dispute.constants';
import { PriorityTokenService } from '../priority-token/priority-token.service';
import { DisputeError } from './dispute.errors';

@Injectable()
export class DisputeService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reservationSvc: ReservationService,
    private readonly storage: StorageService,
    private readonly priorityTokens: PriorityTokenService,
  ) {}

  requestUploadUrl(
    buyerId: string,
    file: UploadUrlRequest,
  ): Promise<UploadTargetResponse> {
    return this.storage.createUploadTarget(
      file,
      DISPUTE_PHOTO_CONSTRAINTS,
      buyerId,
    );
  }

  async open(
    buyerId: string,
    reservationId: string,
    dto: DisputeOpenRequest,
    now: Date = new Date(),
  ): Promise<BuyerDisputeResponse> {
    const [r] = await this.db
      .select({
        status: reservations.status,
        noShowMarkedAt: reservations.noShowMarkedAt,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        venueLat: venues.lat,
        venueLng: venues.lng,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(
        and(
          eq(reservations.id, reservationId),
          eq(reservations.buyerId, buyerId),
          notDeleted(reservations),
        ),
      );
    if (!r) throw new NotFoundException();
    if (r.status !== 'NO_SHOW' || r.noShowMarkedAt === null) {
      throw new DisputeError('WRONG_STATE');
    }
    if (now.getTime() > disputeDeadline(r.noShowMarkedAt).getTime()) {
      throw new DisputeError('DEADLINE_PASSED');
    }

    if (
      dto.swipe &&
      swipeProvesPresence(
        { at: now, lat: dto.swipe.lat, lng: dto.swipe.lng },
        r,
      )
    ) {
      const { lat, lng } = dto.swipe;
      const disputeId = await inTransaction(this.db, async (scope) => {
        const [created] = await scope.tx
          .insert(disputes)
          .values({
            reservationId,
            status: 'AUTO_RESOLVED_BUYER',
            openedAt: now,
          })
          .onConflictDoNothing()
          .returning({ id: disputes.id });
        if (!created) throw new DisputeError('ALREADY_OPEN');
        await this.reservationSvc.apply(
          reservationId,
          { type: 'DISPUTE_AUTO_RESOLVE', at: now, lat, lng },
          now,
          scope,
        );
        return created.id;
      });
      // O13: the swipe proved a false no-show — that is a won dispute too.
      await this.priorityTokens.earn(
        buyerId,
        'DISPUTE_WON',
        reservationId,
        now,
      );
      return this.toResponse(
        disputeId,
        reservationId,
        now,
        'AUTO_RESOLVED_BUYER',
      );
    }

    if (!dto.receiptPhotoKey) throw new DisputeError('RECEIPT_REQUIRED');
    // bind every client-supplied key to THIS buyer's namespace before it
    // reaches storage. A key naming another buyer's (or any) object is refused
    // here — and verifyUpload re-enforces the same prefix structurally.
    this.assertOwnedKey(buyerId, dto.receiptPhotoKey);
    if (dto.bagPhotoKey) this.assertOwnedKey(buyerId, dto.bagPhotoKey);
    await this.storage.verifyUpload(
      dto.receiptPhotoKey,
      DISPUTE_PHOTO_CONSTRAINTS,
      buyerId,
    );
    if (dto.bagPhotoKey) {
      await this.storage.verifyUpload(
        dto.bagPhotoKey,
        DISPUTE_PHOTO_CONSTRAINTS,
        buyerId,
      );
    }
    const [created] = await this.db
      .insert(disputes)
      .values({
        reservationId,
        status: 'OPEN',
        openedAt: now,
        receiptPhotoKey: dto.receiptPhotoKey,
        bagPhotoKey: dto.bagPhotoKey ?? null,
        buyerDescription: dto.description ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: disputes.id });
    if (!created) throw new DisputeError('ALREADY_OPEN');
    return this.toResponse(created.id, reservationId, now, 'OPEN');
  }

  /** The buyer's own disputes (newest first) — the status screen's data. */
  async listMine(buyerId: string): Promise<BuyerDisputeResponse[]> {
    const rows = await this.db
      .select({
        id: disputes.id,
        reservationId: disputes.reservationId,
        status: disputes.status,
        openedAt: disputes.openedAt,
        reservationStatus: reservations.status,
        reservationCode: reservations.code,
        venueName: venues.name,
        receiptPhotoKey: disputes.receiptPhotoKey,
        bagPhotoKey: disputes.bagPhotoKey,
        description: disputes.buyerDescription,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(and(eq(reservations.buyerId, buyerId), notDeleted(disputes)))
      .orderBy(desc(disputes.openedAt));
    return Promise.all(
      rows.map(async ({ receiptPhotoKey, bagPhotoKey, ...rest }) => ({
        ...rest,
        receiptPhotoUrl: await this.presignOrNull(receiptPhotoKey),
        bagPhotoUrl: await this.presignOrNull(bagPhotoKey),
      })),
    );
  }

  /** Photo keys never cross the API — a short-lived GET URL does (or null). */
  private async presignOrNull(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return (await this.storage.getDownloadUrl(key)).url;
    } catch {
      // A presign hiccup renders the thumbnail placeholder, never a 500.
      return null;
    }
  }

  /** A dispute photo key MUST live under this buyer's own namespace. */
  private assertOwnedKey(buyerId: string, key: string): void {
    if (!key.startsWith(`${DISPUTE_PHOTO_CONSTRAINTS.prefix}/${buyerId}/`)) {
      throw new DisputeError('KEY_NOT_OWNED');
    }
  }

  private async toResponse(
    id: string,
    reservationId: string,
    openedAt: Date,
    status: 'OPEN' | 'AUTO_RESOLVED_BUYER',
  ): Promise<BuyerDisputeResponse> {
    const [res] = await this.db
      .select({
        reservationStatus: reservations.status,
        reservationCode: reservations.code,
        venueName: venues.name,
        receiptPhotoKey: disputes.receiptPhotoKey,
        bagPhotoKey: disputes.bagPhotoKey,
        description: disputes.buyerDescription,
      })
      .from(reservations)
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .innerJoin(disputes, eq(disputes.id, id))
      .where(and(eq(reservations.id, reservationId), notDeleted(reservations)));
    return {
      id,
      reservationId,
      status,
      openedAt,
      reservationStatus: res?.reservationStatus ?? 'NO_SHOW',
      reservationCode: res?.reservationCode ?? '',
      venueName: res?.venueName ?? '',
      receiptPhotoUrl: await this.presignOrNull(res?.receiptPhotoKey ?? null),
      bagPhotoUrl: await this.presignOrNull(res?.bagPhotoKey ?? null),
      description: res?.description ?? null,
    };
  }
}
