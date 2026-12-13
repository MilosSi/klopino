import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminVenueDetail,
  AdminVenueListQuery,
  AdminVenueListResponse,
  VenueCreateRequest,
  VenueDetailResponse,
  VenueLifecycleRequest,
  VenueMetrics,
  VenueProfileUpdateRequest,
  VenueResponse,
  VenueTrialAdjustRequest,
} from '@so/contracts';
import type { VenueCancelReason, VenueStatus } from '@so/domain';
import {
  DeadlinePassedError,
  InvalidTransitionError,
  reliabilityScore,
  resolveTrialEnd,
} from '@so/domain';
import { type DbExecutor } from '@so/db/client';
import { notDeleted } from '@so/db/soft-delete';
import { chains, disputes, reservations, venues } from '@so/db/schema';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { inTransaction, type TxScope } from '../db/transaction';
import { ReservationService } from '../reservation/reservation.service';
import { accessibleVenueIds } from '../staff/access';
import { VenueLifecycleError } from './venue-lifecycle.errors';

// Reservation statuses that are terminal outcomes — the denominator for the
// no-show rate. A reservation still RESERVED hasn't produced an outcome yet.
const TERMINAL_RESERVATION_STATUSES = [
  'CANCELLED_ON_TIME',
  'CANCELLED_LATE',
  'COLLECTED',
  'AUTO_CLOSED',
  'NO_SHOW',
] as const;

// Denominator for the venue reliability score (@so/domain venue-reliability):
// the stats.ts outcome trio ONLY. Unlike TERMINAL_RESERVATION_STATUSES above,
// buyer cancellations are excluded — they would dilute the score and turn a
// venue with only buyer-cancels into a false "proven clean" 0 instead of the
// null "no data" the domain contract requires. noShowRate's definition
// (which does include cancellations) is deliberately untouched.
const OUTCOME_RESERVATION_STATUSES = [
  'COLLECTED',
  'AUTO_CLOSED',
  'NO_SHOW',
] as const;

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

@Injectable()
export class VenueService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly audit: AuditService,
    private readonly reservationSvc: ReservationService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(VenueService.name);
  }

  /**
   * Create a venue under a chain. chainId is supplied by the caller from the
   * authenticated chain owner's scope, never from the request body.
   */
  async create(
    input: VenueCreateRequest,
    chainId: string,
  ): Promise<VenueResponse> {
    // the chain's trial config decides whether creation starts the
    // trial clock. ACTIVATION starts it the moment the venue goes live (the
    // insert below); FIRST_PUBLISH leaves trialEndsAt null for the publish
    // trigger in OfferService.
    const [chain] = await this.db
      .select({
        trialDays: chains.trialDays,
        trialStartMode: chains.trialStartMode,
        trialUntil: chains.trialUntil,
      })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) {
      // The session-scoped chain no longer exists (soft-deleted mid-session).
      throw new NotFoundException();
    }
    // A venue added by a chain owner launches ACTIVE: the
    // contract and prices live on the CHAIN (creating a chain IS its
    // onboarding), so a new venue serves and bills immediately. The
    // ONBOARDING status remains only for a future admin-driven flow.
    const now = new Date();
    const rows = await this.db
      .insert(venues)
      .values({
        ...input,
        chainId,
        status: 'ACTIVE',
        // resolveTrialEnd may resolve to null (no trial → billed from day
        // one); trialStartedAt still records that the trigger
        // fired so a later chain trial-config change never restarts it here.
        ...(chain.trialStartMode === 'ACTIVATION'
          ? { trialStartedAt: now, trialEndsAt: resolveTrialEnd(chain, now) }
          : {}),
      })
      .returning();
    return first(rows, 'venue');
  }

  /** Browse list restricted to the venues the caller may access. */
  async list(venueIds: string[]): Promise<VenueResponse[]> {
    if (venueIds.length === 0) return [];
    return this.db
      .select()
      .from(venues)
      .where(and(notDeleted(venues), inArray(venues.id, venueIds)));
  }

  /**
   * Resolve the caller's accessible venue ids from the live DB (its scope), then
   * return the corresponding venue rows. Keeps DB access out of the controller.
   */
  async listForUser(userId: string): Promise<VenueResponse[]> {
    const ids = await accessibleVenueIds(this.db, userId);
    return this.list(ids);
  }

  /** Owner-level detail view including PII fields (fiscalArticleName). */
  async getDetail(
    venueId: string,
    userId: string,
  ): Promise<VenueDetailResponse> {
    const ids = await accessibleVenueIds(this.db, userId);
    const [row] = ids.length
      ? await this.db
          .select({
            id: venues.id,
            chainId: venues.chainId,
            name: venues.name,
            type: venues.type,
            address: venues.address,
            lat: venues.lat,
            lng: venues.lng,
            fiscalArticleName: venues.fiscalArticleName,
            bagDescription: venues.bagDescription,
            status: venues.status,
            usesChainDefault: venues.usesChainDefault,
            publishingPaused: venues.publishingPaused,
            deactivated: venues.deactivated,
            collectedBagsTotal: venues.collectedBagsTotal,
          })
          .from(venues)
          .where(
            and(
              eq(venues.id, venueId),
              inArray(venues.id, ids),
              notDeleted(venues),
            ),
          )
      : [];
    if (!row) {
      throw new NotFoundException();
    }
    return row;
  }

  /**
   * Bounded profile update — only whitelisted fields (name/type/address/lat/lng/
   * fiscalArticleName). status/chainId cannot be changed here even if sent
   * because the Zod DTO strips unknown keys before this method is called
   * (the PIB lives on the chain, not the venue).
   */
  async updateProfile(
    venueId: string,
    userId: string,
    dto: VenueProfileUpdateRequest,
  ): Promise<VenueDetailResponse> {
    const ids = await accessibleVenueIds(this.db, userId);
    if (!ids.includes(venueId)) {
      throw new NotFoundException();
    }
    if (Object.keys(dto).length > 0) {
      await this.db
        .update(venues)
        .set(dto)
        .where(and(eq(venues.id, venueId), notDeleted(venues)));
    }
    return this.getDetail(venueId, userId);
  }

  /**
   * Suspend a venue. Idempotent: the guarded WHERE allows SUSPENDED→SUSPENDED,
   * so re-suspending succeeds without a second audit-worthy state change. A
   * TERMINATED venue is final — distinguish missing (404) from terminated (409)
   * by a follow-up existence read. One tx: guarded update + audit row.
   */
  async suspend(
    adminId: string,
    venueId: string,
    req: VenueLifecycleRequest,
  ): Promise<void> {
    return this.lifecycle(adminId, venueId, req, {
      status: 'SUSPENDED',
      guard: ne(venues.status, 'TERMINATED'),
      action: 'VENUE_SUSPEND',
    });
  }

  /**
   * Reactivate a SUSPENDED venue back to ACTIVE. Only SUSPENDED→ACTIVE is
   * allowed: 0 rows means missing (404) or not-suspended (NOT_SUSPENDED 409).
   */
  async reactivate(adminId: string, venueId: string): Promise<void> {
    return this.lifecycle(
      adminId,
      venueId,
      {},
      {
        status: 'ACTIVE',
        guard: eq(venues.status, 'SUSPENDED'),
        action: 'VENUE_REACTIVATE',
        notFoundReason: 'NOT_SUSPENDED',
      },
    );
  }

  /**
   * Terminate a venue — final. Idempotent: TERMINATED→TERMINATED succeeds.
   * Only a missing venue yields 404. One tx: update + reservation cancels +
   * audit (terminating also cancels every active reservation).
   */
  async terminate(
    adminId: string,
    venueId: string,
    req: VenueLifecycleRequest,
    now: Date = new Date(),
  ): Promise<void> {
    const cancelledReservationCount = await inTransaction(this.db, (scope) =>
      this.terminateWithin(scope, adminId, venueId, req, now),
    );
    this.logger.info(
      {
        action: 'VENUE_TERMINATE',
        actorUserId: adminId,
        targetId: venueId,
        cancelledReservationCount,
      },
      'venue lifecycle transition',
    );
  }

  /**
   * The guarded terminate step, composable into a caller's transaction — the
   * single-venue terminate AND the chain-wide termination („Raskini ceo lanac")
   * drive every venue through THIS, so the guard logic, the reservation
   * cancels and the per-venue VENUE_TERMINATE audit row exist in exactly one
   * place. Returns how many reservations were cancelled.
   *
   * Terminating a venue CANCELS all of its active
   * reservations through the EXISTING venue-cancel pipeline —
   * reservation → CANCELLED_BY_VENUE, event row, inventory restore, NO
   * strike, O13 token when past the buyer's cutoff, VENUE_CANCELLED push.
   */
  async terminateWithin(
    scope: TxScope,
    adminId: string,
    venueId: string,
    req: VenueLifecycleRequest,
    now: Date = new Date(),
  ): Promise<number> {
    const { tx } = scope;
    await this.flipStatusWithin(tx, venueId, {
      status: 'TERMINATED',
    });
    const cancelledReservationCount = await this.cancelActiveReservationsWithin(
      scope,
      venueId,
      now,
    );
    await this.audit.record(tx, {
      actorUserId: adminId,
      action: 'VENUE_TERMINATE',
      targetType: 'venue',
      targetId: venueId,
      payload: {
        ...(req.reason ? { reason: req.reason } : {}),
        cancelledReservationCount,
      },
    });
    return cancelledReservationCount;
  }

  /**
   * Cancel every still-RESERVED reservation of the venue via the domain
   * pipeline (ReservationService.apply → transition VENUE_CANCEL), joined to
   * the caller's transaction. The transition function is the guard: a
   * reservation that is no longer cancellable (terminal status, or past the
   * collection deadline where auto-close owns the outcome) is SKIPPED with a
   * warn — it never sinks the terminate. Idempotent by construction: a rerun
   * finds no RESERVED rows (or skips the same uncancellable ones again), and
   * the push ledger + token ledger dedupe their side effects.
   */
  private async cancelActiveReservationsWithin(
    scope: TxScope,
    venueId: string,
    now: Date,
  ): Promise<number> {
    const active = await scope.tx
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(
          eq(reservations.venueId, venueId),
          eq(reservations.status, 'RESERVED'),
          notDeleted(reservations),
        ),
      );
    let cancelled = 0;
    for (const reservation of active) {
      try {
        // VENUE_CLOSED is the honest reason: the lokal is gone for good. The
        // actor override records ADMIN in the event log — the admin drove
        // this, not venue staff.
        await this.reservationSvc.apply(
          reservation.id,
          { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
          now,
          scope,
          'ADMIN',
        );
        cancelled += 1;
      } catch (error) {
        if (
          error instanceof InvalidTransitionError ||
          error instanceof DeadlinePassedError
        ) {
          this.logger.warn(
            {
              reservationId: reservation.id,
              venueId,
              code: error.code,
            },
            'terminate: reservation not cancellable — skipped',
          );
          continue;
        }
        throw error;
      }
    }
    return cancelled;
  }

  private async lifecycle(
    adminId: string,
    venueId: string,
    req: VenueLifecycleRequest,
    opts: {
      status: 'SUSPENDED' | 'ACTIVE';
      action: 'VENUE_SUSPEND' | 'VENUE_REACTIVATE';
      guard?: ReturnType<typeof eq>;
      notFoundReason?: 'NOT_SUSPENDED';
    },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.flipStatusWithin(tx, venueId, opts);
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: opts.action,
        targetType: 'venue',
        targetId: venueId,
        payload: req.reason ? { reason: req.reason } : undefined,
      });
    });

    this.logger.info(
      { action: opts.action, actorUserId: adminId, targetId: venueId },
      'venue lifecycle transition',
    );
  }

  /** The guarded status flip shared by every lifecycle path (no audit here). */
  private async flipStatusWithin(
    tx: DbExecutor,
    venueId: string,
    opts: {
      status: 'SUSPENDED' | 'ACTIVE' | 'TERMINATED';
      guard?: ReturnType<typeof eq>;
      notFoundReason?: 'NOT_SUSPENDED';
    },
  ): Promise<void> {
    const conditions = [eq(venues.id, venueId), notDeleted(venues)];
    if (opts.guard) conditions.push(opts.guard);
    const updated = await tx
      .update(venues)
      .set({ status: opts.status })
      .where(and(...conditions))
      .returning({ id: venues.id });
    if (updated.length === 0) {
      // No row matched: either the venue is missing (→404) or it failed the
      // status guard. Distinguish with a follow-up existence read.
      const [existing] = await tx
        .select({ status: venues.status })
        .from(venues)
        .where(and(eq(venues.id, venueId), notDeleted(venues)));
      if (!existing) throw new NotFoundException();
      if (existing.status === 'TERMINATED') {
        throw new VenueLifecycleError('TERMINATED');
      }
      if (opts.notFoundReason) {
        throw new VenueLifecycleError(opts.notFoundReason);
      }
      // A guarded update with no other failure mode shouldn't reach here.
      throw new NotFoundException();
    }
  }

  /**
   * PATCH /admin/venues/:id/trial — a manual, per-venue trial-end
   * adjustment (negotiated exception); null ends/clears the trial. One tx:
   * read-old + guarded update + VENUE_TRIAL_ADJUST audit ({old, new}). The
   * chain's trial CONFIG is untouched — this touches one venue's clock only.
   * Setting a date also stamps trialStartedAt (COALESCE — never overwritten
   * if already set) so a later first-publish never restarts this venue's
   * trial; clearing to null ("Ukini probni period") leaves trialStartedAt
   * as-is — ending a trial is not the same as never having started one.
   */
  async adjustTrial(
    adminId: string,
    venueId: string,
    dto: VenueTrialAdjustRequest,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Read-old inside the tx so the audited {old} can never race an update.
      const [venue] = await tx
        .select({ trialEndsAt: venues.trialEndsAt })
        .from(venues)
        .where(and(eq(venues.id, venueId), notDeleted(venues)));
      if (!venue) throw new NotFoundException();
      await tx
        .update(venues)
        .set({
          trialEndsAt: dto.trialEndsAt,
          ...(dto.trialEndsAt !== null
            ? { trialStartedAt: sql`coalesce(${venues.trialStartedAt}, now())` }
            : {}),
        })
        .where(and(eq(venues.id, venueId), notDeleted(venues)));
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'VENUE_TRIAL_ADJUST',
        targetType: 'venue',
        targetId: venueId,
        payload: { old: venue.trialEndsAt, new: dto.trialEndsAt },
      });
    });

    this.logger.info(
      { action: 'VENUE_TRIAL_ADJUST', actorUserId: adminId, targetId: venueId },
      'venue trial adjusted',
    );
  }

  /**
   * Derived anti-fraud metrics for a venue — no denormalized counters.
   * noShowRate = NO_SHOW reservations / terminal reservations (0 when none);
   * networkAvg = the same ratio across every live venue; provenFalseNoShows =
   * disputes RESOLVED_BUYER for the venue; autoResolved = AUTO_RESOLVED_BUYER;
   * reliabilityScore = weighted venue-cancellations per outcome reservation
   * (@so/domain reliabilityScore) — the denominator is the stats.ts trio
   * (COLLECTED + AUTO_CLOSED + NO_SHOW, buyer cancellations excluded); null
   * when the venue has no such outcome yet.
   */
  async metrics(venueId: string): Promise<VenueMetrics> {
    const [venueRates, networkRates, disputeCounts, cancelReasonCounts] =
      await Promise.all([
        this.noShowRatesFor(venueId),
        this.noShowRatesFor(null),
        this.disputeCountsFor(venueId),
        this.cancelReasonCountsFor(venueId),
      ]);
    return {
      noShowRate: ratio(venueRates.noShow, venueRates.terminal),
      networkAvg: ratio(networkRates.noShow, networkRates.terminal),
      provenFalseNoShows: disputeCounts.resolvedBuyer,
      autoResolved: disputeCounts.autoResolved,
      reliabilityScore: reliabilityScore(
        cancelReasonCounts,
        venueRates.outcomes,
      ),
      venueCancelCount: Object.values(cancelReasonCounts).reduce(
        (sum, n) => sum + n,
        0,
      ),
    };
  }

  private async noShowRatesFor(
    venueId: string | null,
  ): Promise<{ noShow: number; terminal: number; outcomes: number }> {
    const scope = venueId ? eq(reservations.venueId, venueId) : undefined;
    const [row] = await this.db
      .select({
        noShow: sql<number>`count(*) filter (where ${eq(
          reservations.status,
          'NO_SHOW',
        )})::int`,
        terminal: sql<number>`count(*) filter (where ${inArray(
          reservations.status,
          TERMINAL_RESERVATION_STATUSES,
        )})::int`,
        outcomes: sql<number>`count(*) filter (where ${inArray(
          reservations.status,
          OUTCOME_RESERVATION_STATUSES,
        )})::int`,
      })
      .from(reservations)
      .where(
        scope ? and(notDeleted(reservations), scope) : notDeleted(reservations),
      );
    return {
      noShow: row?.noShow ?? 0,
      terminal: row?.terminal ?? 0,
      outcomes: row?.outcomes ?? 0,
    };
  }

  /** Terminal-outcome-independent: counts CANCELLED_BY_VENUE reservations by reason. */
  private async cancelReasonCountsFor(
    venueId: string,
  ): Promise<Partial<Record<VenueCancelReason, number>>> {
    const rows = await this.db
      .select({
        reason: reservations.cancellationReason,
        count: sql<number>`count(*)::int`,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.venueId, venueId),
          eq(reservations.status, 'CANCELLED_BY_VENUE'),
          notDeleted(reservations),
        ),
      )
      .groupBy(reservations.cancellationReason);
    const counts: Partial<Record<VenueCancelReason, number>> = {};
    for (const row of rows) {
      if (row.reason) counts[row.reason] = row.count;
    }
    return counts;
  }

  private async disputeCountsFor(
    venueId: string,
  ): Promise<{ resolvedBuyer: number; autoResolved: number }> {
    const [row] = await this.db
      .select({
        resolvedBuyer: sql<number>`count(*) filter (where ${eq(
          disputes.status,
          'RESOLVED_BUYER',
        )})::int`,
        autoResolved: sql<number>`count(*) filter (where ${eq(
          disputes.status,
          'AUTO_RESOLVED_BUYER',
        )})::int`,
      })
      .from(disputes)
      .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
      .where(and(eq(reservations.venueId, venueId), notDeleted(disputes)));
    return {
      resolvedBuyer: row?.resolvedBuyer ?? 0,
      autoResolved: row?.autoResolved ?? 0,
    };
  }

  /**
   * Admin „Lokali" list: a paginated identity/lifecycle envelope —
   * NO metrics here (the anti-fraud Pregled owns metrics; the red-flag rule
   * lives in /admin/metrics). `q` searches venue name, chain name and chain PIB (the legal
   * entity's). statusCounts (the filter pills) honour the q/chainId filters but never the status filter,
   * so the pills always show the whole per-status picture; `total` for the
   * active status filter is then derived from the same grouped pass — one
   * aggregate query, one page query.
   */
  async adminList(query: AdminVenueListQuery): Promise<AdminVenueListResponse> {
    const scope: SQL[] = [notDeleted(venues)];
    if (query.chainId) scope.push(eq(venues.chainId, query.chainId));
    if (query.q) {
      const pattern = `%${query.q}%`;
      // `or` never returns undefined for a non-empty arg list.
      scope.push(
        or(
          ilike(venues.name, pattern),
          ilike(chains.name, pattern),
          // The legal-entity PIB lives on the chain, not the venue.
          ilike(chains.pib, pattern),
        ) as SQL,
      );
    }
    const grouped = await this.db
      .select({ status: venues.status, count: sql<number>`count(*)::int` })
      .from(venues)
      .leftJoin(chains, and(eq(venues.chainId, chains.id), notDeleted(chains)))
      .where(and(...scope))
      .groupBy(venues.status);
    const statusCounts: Record<VenueStatus, number> = {
      ACTIVE: 0,
      ONBOARDING: 0,
      SUSPENDED: 0,
      TERMINATED: 0,
    };
    for (const row of grouped) statusCounts[row.status] = row.count;
    const total = query.status
      ? statusCounts[query.status]
      : Object.values(statusCounts).reduce((sum, n) => sum + n, 0);

    const rowScope = query.status
      ? [...scope, eq(venues.status, query.status)]
      : scope;
    const sortColumn = {
      name: venues.name,
      createdAt: venues.createdAt,
      status: venues.status,
    }[query.sort];
    const direction = query.desc ? desc : asc;
    const items = await this.db
      .select({
        id: venues.id,
        name: venues.name,
        // Both chain fields come from the JOINED row so they null out together
        // (e.g. a soft-deleted chain) — never a dangling chainId without name.
        chainId: chains.id,
        chainName: chains.name,
        address: venues.address,
        status: venues.status,
        createdAt: venues.createdAt,
        trialEndsAt: venues.trialEndsAt,
      })
      .from(venues)
      .leftJoin(chains, and(eq(venues.chainId, chains.id), notDeleted(chains)))
      .where(and(...rowScope))
      // Stable pagination: name + id as tiebreaks.
      .orderBy(direction(sortColumn), asc(venues.name), asc(venues.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    return {
      items,
      total,
      statusCounts,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Admin venue detail: profile fields + derived metrics + trial end. */
  async adminDetail(venueId: string): Promise<AdminVenueDetail> {
    const [row] = await this.db
      .select({
        id: venues.id,
        name: venues.name,
        status: venues.status,
        trialEndsAt: venues.trialEndsAt,
      })
      .from(venues)
      .where(and(eq(venues.id, venueId), notDeleted(venues)));
    if (!row) throw new NotFoundException();
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      metrics: await this.metrics(venueId),
      trialEndsAt: row.trialEndsAt,
    };
  }
}

/** Safe ratio — a zero denominator yields 0, never NaN. */
function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}
