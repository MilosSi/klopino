import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminBuyerDetail,
  AdminBuyerListQuery,
  AdminBuyerListResponse,
  BuyerBanRequest,
  Locale,
} from '@so/contracts';
import {
  auditEvents,
  buyers,
  dailyOffers,
  ratings,
  reservations,
  strikes,
  users,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  BAN_THRESHOLD,
  InvalidTransitionError,
  isBuyerBanned,
  RESERVATION_STATUSES,
  type ReservationStatus,
} from '@so/domain';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { escapeLike } from '../common/escape-like';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { inTransaction, type TxScope } from '../db/transaction';
import { AuditService } from '../audit/audit.service';
import { maskPhone } from '../common/mask-phone';
import { EmailService } from '../infra/email/email.service';
import { renderEmail } from '../infra/email/templates/email-templates';
import { PriorityTokenService } from '../priority-token/priority-token.service';
import { ReservationService } from '../reservation/reservation.service';
import { activeStrikesWhere } from '../common/active-strikes';

type HabitBucket = 'collected' | 'noShows' | 'cancels' | 'active';

/**
 * „Navike" bucketing: every reservation status maps into exactly
 * one habit bucket. The exhaustive switch means a NEW status breaks this file
 * at compile time instead of silently vanishing from the admin stats.
 */
function habitBucket(status: ReservationStatus): HabitBucket {
  switch (status) {
    case 'COLLECTED':
    case 'AUTO_CLOSED':
      return 'collected';
    case 'NO_SHOW':
      return 'noShows';
    case 'CANCELLED_ON_TIME':
    case 'CANCELLED_LATE':
    case 'CANCELLED_BY_VENUE':
      return 'cancels';
    case 'RESERVED':
      return 'active';
    default:
      return status satisfies never;
  }
}

/** The statuses the „Omiljeni lokali" ranking counts — derived, never re-listed. */
const COLLECTED_OUTCOME_STATUSES = RESERVATION_STATUSES.filter(
  (status) => habitBucket(status) === 'collected',
);

@Injectable()
export class AdminBuyerService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly audit: AuditService,
    private readonly priorityTokens: PriorityTokenService,
    private readonly reservationSvc: ReservationService,
    private readonly email: EmailService,
    private readonly config: ConfigService<Env, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AdminBuyerService.name);
  }

  /**
   * The browsable „Kupci" table: an empty `q` lists the whole base (admin-only, logged); `q`
   * matches email/name with a contains ilike and the phone with a normalized
   * needle (strips spaces/dashes and a leading local 0) so „060 111-2333"
   * hits the stored „+381601112333". `status` filters by EFFECTIVE status.
   * Only whitelisted identity fields leave; the phone is masked here.
   */
  async list(
    query: AdminBuyerListQuery,
    actorUserId: string,
    now: Date = new Date(),
  ): Promise<AdminBuyerListResponse> {
    const scope: SQL[] = [notDeleted(buyers)];
    const q = query.q?.trim() ?? '';
    if (q.length > 0) {
      // Wildcards in q must match literally — an unescaped '%' would widen a
      // contains-search into everything.
      const conditions: SQL[] = [
        ilike(buyers.email, `%${escapeLike(q)}%`),
        ilike(buyers.name, `%${escapeLike(q)}%`),
      ];
      const digits = q.replace(/[\s-]/g, '');
      // Serbian local format carries a leading 0 the +381 form drops.
      const phoneNeedle = digits.startsWith('0') ? digits.slice(1) : digits;
      if (phoneNeedle.length >= 3) {
        conditions.push(ilike(buyers.phone, `%${escapeLike(phoneNeedle)}%`));
      }
      // `or` never returns undefined for a non-empty arg list.
      scope.push(or(...conditions) as SQL);
    } else {
      // Browse-all over the most sensitive table in the system — every such
      // read leaves an actor trail (spec 4b section B).
      this.logger.info(
        { op: 'buyerListBrowse', actorUserId },
        'admin browsed the buyer base',
      );
    }

    // SQL mirror of the domain read-side ban rule — keep in sync with
    // `isBuyerBanned` in @so/domain (packages/domain/src/reservation/
    // strikes.ts): BANNED counts only while permanent (no expiry) or the
    // timed expiry is still in the future. The domain fn stays the authority
    // for per-row mapping below; the e2e proves both agree on the
    // expired-ban row. `and`/`or` never return undefined for non-empty args.
    const bannedNow = and(
      eq(buyers.status, 'BANNED'),
      or(isNull(buyers.banExpiresAt), gt(buyers.banExpiresAt, now)) as SQL,
    ) as SQL;

    // statusCounts honour q but never the status filter, so the pills always
    // show the whole per-status picture; `total` derives from the same pass.
    const [counted] = await this.db
      .select({
        active: sql<number>`count(*) filter (where ${not(bannedNow)})::int`,
        banned: sql<number>`count(*) filter (where ${bannedNow})::int`,
      })
      .from(buyers)
      .where(and(...scope));
    const statusCounts = {
      ACTIVE: counted?.active ?? 0,
      BANNED: counted?.banned ?? 0,
    };
    const total = query.status
      ? statusCounts[query.status]
      : statusCounts.ACTIVE + statusCounts.BANNED;

    const rowScope =
      query.status === undefined
        ? scope
        : [...scope, query.status === 'BANNED' ? bannedNow : not(bannedNow)];

    // Live strike counts in one grouped pass (no per-row subquery, no N+1).
    const strikeCounts = this.db
      .select({
        buyerId: strikes.buyerId,
        activeStrikes: sql<number>`count(*)::int`.as('active_strikes'),
      })
      .from(strikes)
      .where(activeStrikesWhere(now))
      .groupBy(strikes.buyerId)
      .as('strike_counts');

    const sortColumn = {
      memberSince: buyers.createdAt,
      savedMeals: buyers.savedMealsCount,
      name: buyers.name,
    }[query.sort];
    const direction = query.desc ? desc : asc;
    // No index on savedMealsCount for this sort — deliberate: the buyer table
    // is pilot-small; revisit with an index when it grows.
    const rows = await this.db
      .select({
        id: buyers.id,
        name: buyers.name,
        email: buyers.email,
        phone: buyers.phone,
        status: buyers.status,
        banExpiresAt: buyers.banExpiresAt,
        memberSince: buyers.createdAt,
        savedMealsCount: buyers.savedMealsCount,
        activeStrikes: sql<number>`coalesce(${strikeCounts.activeStrikes}, 0)::int`,
      })
      .from(buyers)
      .leftJoin(strikeCounts, eq(strikeCounts.buyerId, buyers.id))
      .where(and(...rowScope))
      // Stable pagination: id as the tiebreak.
      .orderBy(direction(sortColumn), asc(buyers.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        phoneMasked: maskPhone(row.phone),
        status: row.status,
        // Same server-side rule as the detail — the list must never make the
        // client re-derive ban math (an expired timed ban reads ACTIVE). The
        // domain fn is the authority the `bannedNow` SQL above mirrors.
        effectiveStatus: isBuyerBanned(
          {
            status: row.status,
            banExpiresAt: row.banExpiresAt ?? null,
          },
          now,
        )
          ? ('BANNED' as const)
          : ('ACTIVE' as const),
        banExpiresAt: row.banExpiresAt ?? null,
        memberSince: row.memberSince,
        savedMealsCount: row.savedMealsCount,
        activeStrikes: row.activeStrikes,
      })),
      total,
      statusCounts,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * Full buyer context for the admin reviewer („Kupci";
   * v3 adds the „Navike" blocks). Every successful read logs the actor —
   * profile access to the most sensitive data must be traceable.
   */
  async detail(
    buyerId: string,
    actorUserId: string,
    now: Date = new Date(),
  ): Promise<AdminBuyerDetail> {
    const [buyer] = await this.db
      .select({
        id: buyers.id,
        name: buyers.name,
        email: buyers.email,
        emailVerifiedAt: buyers.emailVerifiedAt,
        phone: buyers.phone,
        status: buyers.status,
        banExpiresAt: buyers.banExpiresAt,
        savedMealsCount: buyers.savedMealsCount,
        memberSince: buyers.createdAt,
      })
      .from(buyers)
      .where(and(eq(buyers.id, buyerId), notDeleted(buyers)));
    if (!buyer) throw new NotFoundException();

    // Sensitive-data access trail (spec 4b) — logged only for real profiles
    // (a 404 probe never confirms existence, and there is nothing to trace).
    this.logger.info(
      { op: 'buyerDetailView', buyerId, actorUserId },
      'admin viewed a buyer profile',
    );

    // Read-side ban truth: an expired timed ban renders Aktivan even before
    // the cron sweep normalizes the raw status column.
    const effectivelyBanned = isBuyerBanned(
      { status: buyer.status, banExpiresAt: buyer.banExpiresAt },
      now,
    );

    // Active strikes: not soft-deleted, not expired; newest first.
    const strikeRows = await this.db
      .select({
        id: strikes.id,
        reason: strikes.reason,
        at: strikes.at,
        expiresAt: strikes.expiresAt,
      })
      .from(strikes)
      .where(and(eq(strikes.buyerId, buyerId), activeStrikesWhere(now)))
      .orderBy(desc(strikes.at), desc(strikes.id));

    // Recent outcomes: last 10 reservations, newest first, with the venue and
    // the short code — the „gde i kada" view (4b).
    const recentRows = await this.db
      .select({
        reservationId: reservations.id,
        status: reservations.status,
        date: reservations.date,
        venueName: venues.name,
        code: reservations.code,
      })
      .from(reservations)
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(eq(reservations.buyerId, buyerId))
      // uuidv7 ids are time-ordered — deterministic among same-day rows.
      .orderBy(desc(reservations.date), desc(reservations.id))
      .limit(10);

    // „Navike" stats: one grouped pass over ALL reservations, bucketed by the
    // exhaustive habitBucket() switch (RESERVED counts only in the total).
    const statusRows = await this.db
      .select({
        status: reservations.status,
        count: sql<number>`count(*)::int`,
      })
      .from(reservations)
      .where(eq(reservations.buyerId, buyerId))
      .groupBy(reservations.status);
    const stats = {
      totalReservations: 0,
      collected: 0,
      noShows: 0,
      cancels: 0,
    };
    for (const row of statusRows) {
      stats.totalReservations += row.count;
      const bucket = habitBucket(row.status);
      if (bucket !== 'active') stats[bucket] += row.count;
    }

    // „Omiljeni lokali": top 5 venues by collected outcomes, newest date per
    // venue; name as the deterministic tiebreak on equal counts.
    const topVenueRows = await this.db
      .select({
        venueName: venues.name,
        collectedCount: sql<number>`count(*)::int`,
        lastCollectedAt: sql<string>`max(${reservations.date})`,
      })
      .from(reservations)
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(
        and(
          eq(reservations.buyerId, buyerId),
          inArray(reservations.status, COLLECTED_OUTCOME_STATUSES),
        ),
      )
      .groupBy(venues.id, venues.name)
      .orderBy(sql`count(*) desc`, asc(venues.name))
      .limit(5);

    // Still-RESERVED reservations with the venue + offer join, soonest first.
    const activeReservationRows = await this.db
      .select({
        id: reservations.id,
        code: reservations.code,
        status: reservations.status,
        venueName: venues.name,
        venueAddress: venues.address,
        date: reservations.date,
        windowStartUtc: dailyOffers.windowStartUtc,
        windowEndUtc: dailyOffers.windowEndUtc,
        price: dailyOffers.price,
      })
      .from(reservations)
      .innerJoin(dailyOffers, eq(reservations.dailyOfferId, dailyOffers.id))
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(
        and(
          eq(reservations.buyerId, buyerId),
          eq(reservations.status, 'RESERVED'),
          notDeleted(reservations),
        ),
      )
      .orderBy(asc(reservations.date), asc(reservations.id));

    // Last 5 ratings; countsNow = the reservation is CURRENTLY collected (O14
    // read-side validity — a no-show mark silently drops the rating).
    const ratingRows = await this.db
      .select({
        stars: ratings.stars,
        venueName: venues.name,
        date: ratings.createdAt,
        reservationStatus: reservations.status,
      })
      .from(ratings)
      .innerJoin(reservations, eq(ratings.reservationId, reservations.id))
      .innerJoin(venues, eq(ratings.venueId, venues.id))
      .where(and(eq(ratings.buyerId, buyerId), notDeleted(ratings)))
      .orderBy(desc(ratings.createdAt), desc(ratings.id))
      .limit(5);

    return {
      id: buyer.id,
      phoneMasked: maskPhone(buyer.phone),
      status: buyer.status,
      banExpiresAt: buyer.banExpiresAt ?? null,
      activeStrikes: strikeRows.length,
      recentOutcomes: recentRows.map((r) => ({
        reservationId: r.reservationId,
        status: r.status,
        date: r.date,
        venueName: r.venueName,
        code: r.code,
      })),
      stats,
      topVenues: topVenueRows,
      name: buyer.name,
      email: buyer.email,
      emailVerified: buyer.emailVerifiedAt !== null,
      memberSince: buyer.memberSince,
      savedMealsCount: buyer.savedMealsCount,
      effectiveStatus: effectivelyBanned ? 'BANNED' : 'ACTIVE',
      banContext: effectivelyBanned ? await this.banContext(buyerId) : null,
      strikes: strikeRows.map((s) => ({
        id: s.id,
        reason: s.reason,
        at: s.at,
        expiresAt: s.expiresAt,
      })),
      banThreshold: BAN_THRESHOLD,
      activeReservations: activeReservationRows,
      lastRatings: ratingRows.map((r) => ({
        stars: r.stars,
        venueName: r.venueName,
        date: r.date,
        countsNow: r.reservationStatus === 'COLLECTED',
      })),
      priorityTokens: await this.priorityTokens.listMine(buyerId, now),
    };
  }

  /**
   * Who paused this buyer, why and when — the LATEST BUYER_BAN/BUYER_AUTO_BAN
   * audit row. byName joins users on actorUserId; null actor = system auto-ban.
   */
  private async banContext(
    buyerId: string,
  ): Promise<AdminBuyerDetail['banContext']> {
    const [row] = await this.db
      .select({
        reason: sql<string | null>`${auditEvents.payload}->>'reason'`,
        byName: users.name,
        at: auditEvents.createdAt,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.actorUserId, users.id))
      .where(
        and(
          eq(auditEvents.targetType, 'buyer'),
          eq(auditEvents.targetId, buyerId),
          inArray(auditEvents.action, ['BUYER_BAN', 'BUYER_AUTO_BAN']),
        ),
      )
      // uuidv7 ids are time-ordered — a deterministic tiebreak for same-ms rows.
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(1);
    if (!row) return null;
    return { reason: row.reason, byName: row.byName ?? null, at: row.at };
  }

  /**
   * Remove one strike (soft delete; history survives). The guarded
   * UPDATE checks buyer + liveness in the query itself: a wrong buyer, foreign
   * strike or an already-removed one all yield 404 (no existence leaks; a
   * second call 404s — documented, acceptable). Does NOT auto-unban: a pause
   * is lifted only by the explicit unban endpoint, one audit trail per state
   * change. One tx: guarded UPDATE + BUYER_STRIKE_REMOVE audit row.
   */
  async removeStrike(
    adminId: string,
    buyerId: string,
    strikeId: string,
    now: Date = new Date(),
  ): Promise<AdminBuyerDetail> {
    await this.db.transaction(async (tx) => {
      const [removed] = await tx
        .update(strikes)
        .set({ deletedAt: now })
        .where(
          and(
            eq(strikes.id, strikeId),
            eq(strikes.buyerId, buyerId),
            notDeleted(strikes),
          ),
        )
        .returning({ reason: strikes.reason });
      if (!removed) throw new NotFoundException();

      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'BUYER_STRIKE_REMOVE',
        targetType: 'buyer',
        targetId: buyerId,
        payload: { strikeId, reason: removed.reason },
      });
    });

    this.logger.info(
      {
        action: 'BUYER_STRIKE_REMOVE',
        actorUserId: adminId,
        targetId: buyerId,
        strikeId,
      },
      'buyer strike removed',
    );
    return this.detail(buyerId, adminId, now);
  }

  /**
   * Ban a buyer for `days` days; without `days` the ban is PERMANENT
   * (banExpiresAt null — only an explicit unban lifts it).
   * Idempotent re-ban updates the expiry. One transaction: guarded UPDATE +
   * ADMIN_CANCEL of every still-RESERVED reservation (bags return to the
   * pool; the venue "learns" through state — the reservation shows cancelled
   * in its panel; no venue push infra exists, decision recorded) + audit row.
   * The buyer mail goes out post-commit, best-effort.
   */
  async ban(
    adminId: string,
    buyerId: string,
    dto: BuyerBanRequest,
    now: Date = new Date(),
  ): Promise<AdminBuyerDetail> {
    const banExpiresAt =
      dto.days === undefined
        ? null
        : new Date(now.getTime() + dto.days * 86_400_000);

    const banned = await inTransaction(this.db, async (scope) => {
      const { tx } = scope;
      const [updated] = await tx
        .update(buyers)
        .set({ status: 'BANNED', banExpiresAt })
        .where(and(eq(buyers.id, buyerId), notDeleted(buyers)))
        .returning({
          id: buyers.id,
          email: buyers.email,
          locale: buyers.locale,
        });
      if (!updated) throw new NotFoundException();

      const cancelledReservationCount =
        await this.cancelActiveReservationsWithin(scope, buyerId, now);

      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'BUYER_BAN',
        targetType: 'buyer',
        targetId: buyerId,
        // days: null in the audit record means the ban is permanent.
        payload: {
          reason: dto.reason,
          days: dto.days ?? null,
          cancelledReservationCount,
        },
      });
      return { email: updated.email, locale: updated.locale };
    });

    this.logger.info(
      { action: 'BUYER_BAN', actorUserId: adminId, targetId: buyerId },
      'buyer banned',
    );
    await this.sendBanMail(
      banned.email,
      banned.locale,
      dto.reason,
      banExpiresAt,
    );
    return this.detail(buyerId, adminId, now);
  }

  /**
   * Cancel every still-RESERVED reservation of the buyer through the domain
   * pipeline (ADMIN_CANCEL: no strike, no token, inventory restored, event
   * actor ADMIN) — joined to the ban's transaction. Mirrors the venue
   * terminate loop: a reservation the transition rejects (terminal race) is
   * SKIPPED with a warn, never sinks the ban. Idempotent by construction — a
   * re-ban finds no RESERVED rows.
   */
  private async cancelActiveReservationsWithin(
    scope: TxScope,
    buyerId: string,
    now: Date,
  ): Promise<number> {
    const active = await scope.tx
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(
          eq(reservations.buyerId, buyerId),
          eq(reservations.status, 'RESERVED'),
          notDeleted(reservations),
        ),
      );
    let cancelled = 0;
    for (const reservation of active) {
      try {
        await this.reservationSvc.apply(
          reservation.id,
          { type: 'ADMIN_CANCEL' },
          now,
          scope,
        );
        cancelled += 1;
      } catch (error) {
        if (error instanceof InvalidTransitionError) {
          this.logger.warn(
            { reservationId: reservation.id, buyerId, code: error.code },
            'ban: reservation not cancellable — skipped',
          );
          continue;
        }
        throw error;
      }
    }
    return cancelled;
  }

  /** Post-commit, best-effort ban notification — a mail failure never undoes a ban. */
  private async sendBanMail(
    to: string,
    locale: Locale,
    reason: string,
    banExpiresAt: Date | null,
  ): Promise<void> {
    try {
      await this.email.send({
        to,
        ...renderEmail(
          { kind: 'BUYER_BAN', reason, banExpiresAt },
          locale,
          this.config.get('WEB_BASE_URL', { infer: true }),
        ),
      });
    } catch {
      // EmailService already logged the failure (masked recipient, latency).
      this.logger.warn('ban mail failed — ban stands');
    }
  }

  /**
   * Lift a ban: set status ACTIVE, clear banExpiresAt. One transaction: guarded
   * UPDATE + audit row.
   */
  async unban(adminId: string, buyerId: string): Promise<AdminBuyerDetail> {
    await this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(buyers)
        .set({ status: 'ACTIVE', banExpiresAt: null })
        .where(and(eq(buyers.id, buyerId), notDeleted(buyers)))
        .returning({ id: buyers.id });
      if (!updated) throw new NotFoundException();

      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'BUYER_UNBAN',
        targetType: 'buyer',
        targetId: buyerId,
      });
    });

    this.logger.info(
      { action: 'BUYER_UNBAN', actorUserId: adminId, targetId: buyerId },
      'buyer unbanned',
    );
    return this.detail(buyerId, adminId);
  }
}
