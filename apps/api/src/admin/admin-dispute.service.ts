import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminDisputeDetail,
  AdminDisputeResponse,
  DisputeQueueQuery,
  DisputeQueueResponse,
} from '@so/contracts';
import type {
  DisputeOverrideRequest,
  DisputeResolveRequest,
} from '@so/contracts';
import {
  buyers,
  chains,
  dailyOffers,
  disputes,
  reservations,
  strikes,
  users,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  billingPeriodOf,
  belgradeDateISO,
  disputeDeadline,
  disputeDisplayCode,
  disputeOverdueCutoff,
  inTrial,
  isNoShowRedFlag,
  noShowRate,
  PROVEN_FALSE_DISPUTE_STATUSES,
  reliabilityScore,
  soldCount,
  TERMINATION_PROVEN_FALSE_DISPUTES,
  VENUE_CANCEL_REASONS,
  type VenueCancelReason,
} from '@so/domain';
import {
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  sql,
} from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { reservationBagFee } from '../billing/reservation-bag-fee';
import { PriorityTokenService } from '../priority-token/priority-token.service';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { inTransaction } from '../db/transaction';
import { maskPhone } from '../common/mask-phone';
import { PushSenderService } from '../push/push-sender.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../infra/storage/storage.service';
import { ReservationService } from '../reservation/reservation.service';
import { DisputeAdminError } from './admin-dispute.errors';
import { activeStrikesWhere } from '../common/active-strikes';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// `disputes.resolvedBy` is text and historically held non-uuid values; only a
// uuid is looked up as a user id (resolvedByName).
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AdminDisputeService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reservations: ReservationService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly pushSender: PushSenderService,
    private readonly priorityTokens: PriorityTokenService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AdminDisputeService.name);
  }

  /**
   * The admin Sporovi queue (S7 step 4): open-first, oldest-first, server-side
   * paginated, with the badge/pill counts. Deadlines cross as data — the
   * decision deadline is domain math (`disputeDeadline`), never recomputed by
   * the frontend.
   */
  async queue(
    query: DisputeQueueQuery,
    now: Date = new Date(),
  ): Promise<DisputeQueueResponse> {
    const filterWhere = and(
      notDeleted(disputes),
      ...(query.filter === 'open' ? [eq(disputes.status, 'OPEN')] : []),
    );

    const rows = await this.db
      .select({
        id: disputes.id,
        reservationId: disputes.reservationId,
        venueId: venues.id,
        venueName: venues.name,
        venueAddress: venues.address,
        buyerName: buyers.name,
        buyerPhone: buyers.phone,
        reservationDate: reservations.date,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        noShowMarkedAt: reservations.noShowMarkedAt,
        openedAt: disputes.openedAt,
        status: disputes.status,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .innerJoin(buyers, eq(reservations.buyerId, buyers.id))
      .where(filterWhere)
      .orderBy(sql`(${disputes.status} = 'OPEN') desc`, asc(disputes.openedAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const [totalRow] = await this.db
      .select({ value: count() })
      .from(disputes)
      .where(filterWhere);

    // One grouped pass over ALL live disputes for the pills; "overdue" is the
    // domain deadline inverted into a set predicate (disputeOverdueCutoff),
    // so the 24h rule never gets inlined here.
    const overdueBefore = disputeOverdueCutoff(now);
    const [agg] = await this.db
      .select({
        openCount: sql<number>`count(*) filter (where ${eq(disputes.status, 'OPEN')})::int`,
        allCount: sql<number>`count(*)::int`,
        overdueCount: sql<number>`count(*) filter (where ${and(
          eq(disputes.status, 'OPEN'),
          lt(reservations.noShowMarkedAt, overdueBefore),
        )})::int`,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(notDeleted(disputes));

    return {
      items: rows.map((row) => ({
        id: row.id,
        reservationId: row.reservationId,
        code: disputeDisplayCode(row.id),
        venue: {
          id: row.venueId,
          name: row.venueName,
          address: row.venueAddress,
        },
        buyerName: row.buyerName,
        buyerPhoneMasked: maskPhone(row.buyerPhone),
        reservationDate: row.reservationDate,
        windowStartUtc: row.windowStartUtc,
        windowEndUtc: row.windowEndUtc,
        decisionDeadlineUtc: row.noShowMarkedAt
          ? disputeDeadline(row.noShowMarkedAt)
          : null,
        openedAt: row.openedAt,
        status: row.status,
      })),
      total: totalRow?.value ?? 0,
      openCount: agg?.openCount ?? 0,
      allCount: agg?.allCount ?? 0,
      overdueCount: agg?.overdueCount ?? 0,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Full dispute context for the admin reviewer; presigns photo keys. */
  async detail(
    id: string,
    now: Date = new Date(),
  ): Promise<AdminDisputeDetail> {
    const [row] = await this.db
      .select({
        id: disputes.id,
        reservationId: disputes.reservationId,
        status: disputes.status,
        openedAt: disputes.openedAt,
        resolvedBy: disputes.resolvedBy,
        resolvedAt: disputes.resolvedAt,
        overriddenAt: disputes.overriddenAt,
        overrideReason: disputes.overrideReason,
        statusBeforeOverride: disputes.statusBeforeOverride,
        notes: disputes.notes,
        buyerDescription: disputes.buyerDescription,
        receiptPhotoKey: disputes.receiptPhotoKey,
        bagPhotoKey: disputes.bagPhotoKey,
        reservationCode: reservations.code,
        reservationDate: reservations.date,
        noShowMarkedAt: reservations.noShowMarkedAt,
        venueId: venues.id,
        venueName: venues.name,
        venueAddress: venues.address,
        // SUF QR carries the LEGAL ENTITY's PIB — that is the chain's.
        pib: chains.pib,
        fiscalArticleName: venues.fiscalArticleName,
        trialEndsAt: venues.trialEndsAt,
        chainName: chains.name,
        chainId: chains.id,
        buyerId: buyers.id,
        buyerName: buyers.name,
        buyerPhone: buyers.phone,
        buyerCreatedAt: buyers.createdAt,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        price: dailyOffers.price,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .innerJoin(chains, eq(venues.chainId, chains.id))
      .innerJoin(buyers, eq(reservations.buyerId, buyers.id))
      .where(and(eq(disputes.id, id), notDeleted(disputes)));
    if (!row) throw new NotFoundException();

    // Active strikes: not soft-deleted, not expired (same predicate as the
    // admin buyer detail).
    const [strikeAgg] = await this.db
      .select({ value: count() })
      .from(strikes)
      .where(and(eq(strikes.buyerId, row.buyerId), activeStrikesWhere(now)));
    // Disputes this buyer lost — resolved in the venue's favour.
    const [lostAgg] = await this.db
      .select({ value: count() })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(
        and(
          eq(reservations.buyerId, row.buyerId),
          eq(disputes.status, 'RESOLVED_VENUE'),
          notDeleted(disputes),
        ),
      );

    const venueHistory = await this.venueHistory(row.venueId, now);

    return {
      id: row.id,
      reservationId: row.reservationId,
      code: disputeDisplayCode(row.id),
      status: row.status,
      openedAt: row.openedAt,
      resolvedBy: row.resolvedBy,
      resolvedByName: await this.resolvedByName(row.resolvedBy),
      resolvedAt: row.resolvedAt,
      // Whitelist parity with resolvedBy: date + prior status + reason only,
      // never the overriding admin's id.
      override: row.overriddenAt
        ? {
            overriddenAt: row.overriddenAt,
            statusBeforeOverride: row.statusBeforeOverride ?? row.status,
            reason: row.overrideReason ?? '',
          }
        : null,
      notes: row.notes,
      buyerDescription: row.buyerDescription,
      reservationCode: row.reservationCode,
      reservationDate: row.reservationDate,
      decisionDeadlineUtc: row.noShowMarkedAt
        ? disputeDeadline(row.noShowMarkedAt)
        : null,
      receiptPhotoUrl: await this.presignOrNull(row.receiptPhotoKey),
      bagPhotoUrl: await this.presignOrNull(row.bagPhotoKey),
      venue: {
        id: row.venueId,
        name: row.venueName,
        address: row.venueAddress,
        chainName: row.chainName,
      },
      buyer: {
        name: row.buyerName,
        phoneMasked: maskPhone(row.buyerPhone),
        memberSince: row.buyerCreatedAt,
        activeStrikes: strikeAgg?.value ?? 0,
        lostDisputes: lostAgg?.value ?? 0,
      },
      billing: {
        // Exactly what a buyer-favour correction would book NOW — the
        // same read path as apply-effects (resolution period's pricing × the
        // offer snapshot price), so preview == booking.
        bagFee: (
          await reservationBagFee(this.db, {
            chainId: row.chainId,
            now,
            price: row.price,
          })
        ).amount,
        period: billingPeriodOf(now),
        // A correction booked by resolving this dispute would be
        // silenced by the trial — the preview must say so. Keyed to the BAG
        // day (window start), same as apply-effects, so preview == booking
        // even when the resolution lands after the trial end.
        waived: inTrial(row.trialEndsAt, row.windowStartUtc),
      },
      venueHistory,
      suf: {
        pib: row.pib,
        windowStartUtc: row.windowStartUtc,
        windowEndUtc: row.windowEndUtc,
        price: row.price,
        fiscalArticleName: row.fiscalArticleName,
      },
    };
  }

  /**
   * The per-venue context block: outcomes over the trailing 30 Belgrade days
   * (composed through the same domain rules as the anti-fraud Pregled) plus
   * the venue's all-time dispute counters (same predicates as
   * admin-metrics — PROVEN_FALSE_DISPUTE_STATUSES is the shared source).
   */
  private async venueHistory(
    venueId: string,
    now: Date,
  ): Promise<AdminDisputeDetail['venueHistory']> {
    const since = belgradeDateISO(new Date(now.getTime() - THIRTY_DAYS_MS));
    const reasonColumns = Object.fromEntries(
      VENUE_CANCEL_REASONS.map((reason) => [
        `cancel_${reason}`,
        sql<number>`count(*) filter (where ${reservations.status} = 'CANCELLED_BY_VENUE' and ${reservations.cancellationReason} = ${reason})::int`,
      ]),
    );
    const [outcome] = await this.db
      .select({
        collected: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED')::int`,
        autoClosed: sql<number>`count(*) filter (where ${reservations.status} = 'AUTO_CLOSED')::int`,
        noShow: sql<number>`count(*) filter (where ${reservations.status} = 'NO_SHOW')::int`,
        ...reasonColumns,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.venueId, venueId),
          notDeleted(reservations),
          gte(reservations.date, since),
        ),
      );

    const [disputeAgg] = await this.db
      .select({
        open: sql<number>`count(*) filter (where ${eq(disputes.status, 'OPEN')})::int`,
        provenFalse: sql<number>`count(*) filter (where ${inArray(
          disputes.status,
          [...PROVEN_FALSE_DISPUTE_STATUSES],
        )})::int`,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(and(eq(reservations.venueId, venueId), notDeleted(disputes)));

    const counts = {
      collected: outcome?.collected ?? 0,
      autoClosed: outcome?.autoClosed ?? 0,
      noShow: outcome?.noShow ?? 0,
    };
    const terminal = soldCount(counts) + counts.noShow;
    const countsByReason: Partial<Record<VenueCancelReason, number>> = {};
    for (const reason of VENUE_CANCEL_REASONS) {
      const raw = outcome
        ? (outcome as unknown as Record<string, number>)[`cancel_${reason}`]
        : 0;
      countsByReason[reason] = raw ?? 0;
    }

    return {
      noShowRate30d: noShowRate(counts),
      noShowFlagged: isNoShowRedFlag(noShowRate(counts)),
      soldTotal30d: soldCount(counts),
      noShowCount30d: counts.noShow,
      disputesOpen: disputeAgg?.open ?? 0,
      disputesProvenFalse: disputeAgg?.provenFalse ?? 0,
      terminationThreshold: TERMINATION_PROVEN_FALSE_DISPUTES,
      reliabilityScore: reliabilityScore(countsByReason, terminal),
    };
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

  /**
   * Resolve in the buyer's favour (S7b). One transaction: a guarded update that
   * flips OPEN→RESOLVED_BUYER (no row ⇒ NOT_OPEN), the reservation transition
   * (DISPUTE_RESOLVE_BUYER → COLLECTED + corrective billing, strike removed),
   * and the audit row. A deadline/transition throw rolls the dispute update back.
   */
  async resolveBuyer(
    adminId: string,
    id: string,
    dto: DisputeResolveRequest,
    now: Date = new Date(),
  ): Promise<AdminDisputeResponse> {
    return this.resolve(
      adminId,
      id,
      dto,
      now,
      'RESOLVED_BUYER',
      'DISPUTE_RESOLVE_BUYER',
      (openedAt) => ({
        type: 'DISPUTE_RESOLVE_BUYER',
        disputeOpenedAt: openedAt,
      }),
    );
  }

  /**
   * Resolve in the venue's favour (S7c): reservation stays NO_SHOW, the buyer
   * keeps the original strike and NO new strike is added.
   */
  async resolveVenue(
    adminId: string,
    id: string,
    dto: DisputeResolveRequest,
    now: Date = new Date(),
  ): Promise<AdminDisputeResponse> {
    return this.resolve(
      adminId,
      id,
      dto,
      now,
      'RESOLVED_VENUE',
      'DISPUTE_RESOLVE_VENUE',
      () => ({ type: 'DISPUTE_RESOLVE_VENUE' }),
    );
  }

  private async resolve(
    adminId: string,
    id: string,
    dto: DisputeResolveRequest,
    now: Date,
    status: 'RESOLVED_BUYER' | 'RESOLVED_VENUE',
    action: 'DISPUTE_RESOLVE_BUYER' | 'DISPUTE_RESOLVE_VENUE',
    eventFor: (openedAt: Date) => Parameters<ReservationService['apply']>[1],
  ): Promise<AdminDisputeResponse> {
    const [exists] = await this.db
      .select({ id: disputes.id })
      .from(disputes)
      .where(and(eq(disputes.id, id), notDeleted(disputes)));
    if (!exists) throw new NotFoundException();

    const response = await inTransaction(this.db, async (scope) => {
      const { tx } = scope;
      const [updated] = await tx
        .update(disputes)
        .set({
          status,
          resolvedBy: adminId,
          resolvedAt: now,
          notes: dto.notes ?? null,
        })
        .where(
          and(
            eq(disputes.id, id),
            eq(disputes.status, 'OPEN'),
            notDeleted(disputes),
          ),
        )
        .returning({
          reservationId: disputes.reservationId,
          openedAt: disputes.openedAt,
        });
      if (!updated) throw new DisputeAdminError('NOT_OPEN');

      const result = await this.reservations.apply(
        updated.reservationId,
        eventFor(updated.openedAt),
        now,
        scope,
      );

      await this.audit.record(tx, {
        actorUserId: adminId,
        action,
        targetType: 'dispute',
        targetId: id,
      });

      return {
        id,
        status,
        resolvedBy: adminId,
        resolvedAt: now,
        reservationStatus: result.status,
      };
    });

    this.logger.info(
      { action, actorUserId: adminId, targetId: id },
      'dispute resolved',
    );
    // Outcome push AFTER commit (ledger-deduped; a send failure never touches
    // the resolution). The short ref mirrors the app's #SP display rule.
    const [subject] = await this.db
      .select({
        buyerId: reservations.buyerId,
        reservationId: reservations.id,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(eq(disputes.id, id));
    if (subject) {
      await this.pushSender.notifyBuyer(
        subject.buyerId,
        'DISPUTE_RESOLVED',
        id,
        {
          ref: `#${disputeDisplayCode(id)}`,
        },
      );
      // O13: a dispute won by the buyer mints a priority token (the ledger on
      // the source reservation keeps a retried resolve from minting twice).
      if (status === 'RESOLVED_BUYER') {
        await this.priorityTokens.earn(
          subject.buyerId,
          'DISPUTE_WON',
          subject.reservationId,
          now,
        );
      }
    }
    return response;
  }

  /**
   * Decision override / storno: reverse an already resolved
   * dispute — both directions, also on AUTO_RESOLVED_BUYER, at most ONCE per
   * dispute, mandatory reason. One transaction: dispute row locked FOR UPDATE,
   * the domain DISPUTE_OVERRIDE_* transition + compensating effects, the
   * guarded dispute update (`overridden_at IS NULL` is the one-override-max
   * backstop) and the audit row (incl. from→to and the reason). `status` stays
   * the EFFECTIVE outcome; the first decision survives in
   * `statusBeforeOverride`, and `resolvedBy/resolvedAt` move to the overriding
   * admin — the effective decision-maker.
   */
  async override(
    adminId: string,
    id: string,
    dto: DisputeOverrideRequest,
    now: Date = new Date(),
  ): Promise<AdminDisputeResponse> {
    const outcome = await inTransaction(this.db, async (scope) => {
      const { tx } = scope;
      const [row] = await tx
        .select({
          reservationId: disputes.reservationId,
          status: disputes.status,
          overriddenAt: disputes.overriddenAt,
        })
        .from(disputes)
        .where(and(eq(disputes.id, id), notDeleted(disputes)))
        .for('update');
      if (!row) throw new NotFoundException();
      // An OPEN dispute has no decision to override — the normal resolve
      // endpoints own it.
      if (row.status === 'OPEN') throw new DisputeAdminError('NOT_RESOLVED');
      if (row.overriddenAt !== null) {
        throw new DisputeAdminError('ALREADY_OVERRIDDEN');
      }
      const sameOutcome =
        dto.to === 'BUYER'
          ? row.status === 'RESOLVED_BUYER' ||
            row.status === 'AUTO_RESOLVED_BUYER'
          : row.status === 'RESOLVED_VENUE';
      if (sameOutcome) throw new DisputeAdminError('OVERRIDE_SAME_OUTCOME');

      const status =
        dto.to === 'BUYER'
          ? ('RESOLVED_BUYER' as const)
          : ('RESOLVED_VENUE' as const);
      // The reservation event and the audit action share the name on purpose
      // (mirrors the resolve pair).
      const action =
        dto.to === 'BUYER'
          ? ('DISPUTE_OVERRIDE_BUYER' as const)
          : ('DISPUTE_OVERRIDE_VENUE' as const);

      const result = await this.reservations.apply(
        row.reservationId,
        { type: action },
        now,
        scope,
      );

      const [updated] = await tx
        .update(disputes)
        .set({
          status,
          statusBeforeOverride: row.status,
          overriddenBy: adminId,
          overriddenAt: now,
          overrideReason: dto.reason,
          resolvedBy: adminId,
          resolvedAt: now,
        })
        .where(
          and(
            eq(disputes.id, id),
            isNull(disputes.overriddenAt),
            notDeleted(disputes),
          ),
        )
        .returning({ id: disputes.id });
      if (!updated) throw new DisputeAdminError('ALREADY_OVERRIDDEN');

      await this.audit.record(tx, {
        actorUserId: adminId,
        action,
        targetType: 'dispute',
        targetId: id,
        payload: { from: row.status, to: status, reason: dto.reason },
      });

      return {
        status,
        action,
        reservationId: row.reservationId,
        reservationStatus: result.status,
      };
    });

    this.logger.info(
      { action: outcome.action, actorUserId: adminId, targetId: id },
      'dispute decision overridden',
    );
    // Outcome push AFTER commit. Its own kind: the at-most-once ledger row for
    // DISPUTE_RESOLVED was already claimed by the original resolve, so reusing
    // that kind would swallow this send for any manually-resolved dispute.
    const [subject] = await this.db
      .select({ buyerId: reservations.buyerId })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(eq(disputes.id, id));
    if (subject) {
      await this.pushSender.notifyBuyer(
        subject.buyerId,
        'DISPUTE_OVERRIDDEN',
        id,
        {
          ref: `#${disputeDisplayCode(id)}`,
        },
      );
      // O13 also applies to an override in the buyer's favour. Only the
      // VENUE→BUYER direction can land here, so no live DISPUTE_WON token
      // exists yet; the source-reservation ledger still backstops a retry.
      if (outcome.status === 'RESOLVED_BUYER') {
        await this.priorityTokens.earn(
          subject.buyerId,
          'DISPUTE_WON',
          outcome.reservationId,
          now,
        );
      }
    }
    return {
      id,
      status: outcome.status,
      resolvedBy: adminId,
      resolvedAt: now,
      reservationStatus: outcome.reservationStatus,
    };
  }

  /**
   * Display name for the resolving admin („Odlučila Milica Jović"). The
   * column historically holds either a user uuid or a legacy string — only a
   * uuid resolves; anything else (or a vanished user) degrades to null.
   */
  private async resolvedByName(
    resolvedBy: string | null,
  ): Promise<string | null> {
    if (!resolvedBy || !UUID_RE.test(resolvedBy)) return null;
    const [user] = await this.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, resolvedBy));
    return user?.name ?? null;
  }
}
