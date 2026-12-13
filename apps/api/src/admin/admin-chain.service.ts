import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminChainDetail,
  AdminChainListItem,
  AdminChainListQuery,
  AdminChainListResponse,
  AdminChainLogoResponse,
  AdminChainLogoUpdateRequest,
  AdminChainUpdateRequest,
  ChainPricing,
  ChainPricingUpdateRequest,
  ChainTerminateRequest,
  ChainTrialUpdateRequest,
  UploadTargetResponse,
  UploadUrlRequest,
} from '@so/contracts';
import {
  belgradeDateISO,
  billingPeriodOf,
  isNoShowRedFlag,
  nextBillingPeriod,
  noShowRate,
  PROVEN_FALSE_DISPUTE_STATUSES,
  soldCount,
  TERMINATION_PROVEN_FALSE_DISPUTES,
  type VenueStatus,
} from '@so/domain';
import {
  billingItems,
  chainPricing,
  chains,
  disputes,
  reservations,
  users,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { PasswordResetService } from '../auth/password-reset.service';
import {
  resolveChainPricing,
  resolveChainPricingMany,
} from '../billing/chain-pricing';
import {
  CHAIN_LOGO_CONSTRAINTS,
  deleteChainLogoObject,
  presignChainLogo,
} from '../chain/chain-logo';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { inTransaction } from '../db/transaction';
import { StorageService } from '../infra/storage/storage.service';
import { VenueService } from '../venue/venue.service';
import { AdminChainError } from './admin-chain.errors';
import { OnboardingConflictError } from './chain-onboarding.errors';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

interface OutcomeAgg {
  readonly collected: number;
  readonly autoClosed: number;
  readonly noShow: number;
}

/**
 * Admin „Lanci" workspace: list, detail, effective-dated pricing
 * and the chain-wide termination. ADMIN-only (controller-enforced); every mutation
 * writes an audit row in the same transaction.
 */
@Injectable()
export class AdminChainService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly venues: VenueService,
    private readonly audit: AuditService,
    private readonly passwordReset: PasswordResetService,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AdminChainService.name);
  }

  /** First live CHAIN_OWNER by createdAt — the chain's contact/owner card. */
  private ownerEmailSql(): SQL<string | null> {
    // NOTE: `${chains}.id` (table ref + raw column), not `${chains.id}` —
    // drizzle renders a column placeholder in a select-field subquery WITHOUT
    // its table qualifier, which would silently correlate against `u.id`.
    return sql<string | null>`(
      select u.email from users u
      where u.chain_id = ${chains}.id
        and u.role = 'CHAIN_OWNER'
        and u.deleted_at is null
      order by u.created_at asc
      limit 1
    )`;
  }

  /**
   * GET /admin/chains. `q` searches name, PIB and the owner e-mail. Sorting:
   * name pages in SQL; noShowRate is only known AFTER aggregation, so that
   * sort loads every matching chain, composes the rates through the domain
   * rules, orders worst-first (null "no data" last) and slices the page —
   * acceptable because page assembly happens after the grouped aggregates
   * anyway (documented approach, pilot-scale friendly).
   */
  async list(
    query: AdminChainListQuery,
    now: Date = new Date(),
  ): Promise<AdminChainListResponse> {
    const ownerEmail = this.ownerEmailSql();
    const conditions: SQL[] = [notDeleted(chains)];
    if (query.q) {
      const pattern = `%${query.q}%`;
      conditions.push(
        or(
          ilike(chains.name, pattern),
          ilike(chains.pib, pattern),
          sql`${ownerEmail} ilike ${pattern}`,
        ) as SQL,
      );
    }
    const where = and(...conditions);

    const [totalRow] = await this.db
      .select({ value: count() })
      .from(chains)
      .where(where);
    const total = totalRow?.value ?? 0;

    const baseQuery = this.db
      .select({
        id: chains.id,
        name: chains.name,
        pib: chains.pib,
        status: chains.status,
        ownerEmail,
      })
      .from(chains)
      .where(where)
      .orderBy(asc(chains.name), asc(chains.id));
    const chainRows =
      query.sort === 'name'
        ? await baseQuery
            .limit(query.pageSize)
            .offset((query.page - 1) * query.pageSize)
        : await baseQuery;

    const ids = chainRows.map((row) => row.id);
    const [venueCounts, outcomes, pricing] = await Promise.all([
      this.venueCountsByChain(ids),
      this.outcomesByChain(ids, now),
      resolveChainPricingMany(this.db, ids, billingPeriodOf(now)),
    ]);

    let items: AdminChainListItem[] = chainRows.map((row) => {
      const outcome = outcomes.get(row.id) ?? {
        collected: 0,
        autoClosed: 0,
        noShow: 0,
      };
      const fees = pricing.get(row.id);
      return {
        id: row.id,
        name: row.name,
        pib: row.pib,
        status: row.status,
        ownerEmail: row.ownerEmail,
        venueCount: venueCounts.get(row.id) ?? 0,
        soldTotal: soldCount(outcome),
        noShowRate: noShowRate(outcome),
        noShowFlagged: isNoShowRedFlag(noShowRate(outcome)),
        noShowCount: outcome.noShow,
        feeModel: fees?.feeModel ?? 'FIXED',
        bagFee: fees ? fees.bagFee : 0,
        bagFeePercentBp: fees?.bagFeePercentBp ?? null,
        monthlyFeePerVenue: fees?.monthlyFeePerVenue ?? 0,
      };
    });

    if (query.sort === 'noShowRate') {
      // Worst first, no-data last, name as tiebreak — then slice the page.
      items.sort((a, b) => {
        const rateA = a.noShowRate ?? -1;
        const rateB = b.noShowRate ?? -1;
        if (rateA !== rateB) return rateB - rateA;
        return a.name.localeCompare(b.name, 'sr');
      });
      const start = (query.page - 1) * query.pageSize;
      items = items.slice(start, start + query.pageSize);
    }

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /** GET /admin/chains/:id — the full chain workspace; 404 on unknown/deleted. */
  async detail(
    chainId: string,
    now: Date = new Date(),
  ): Promise<AdminChainDetail> {
    const [chain] = await this.db
      .select({
        id: chains.id,
        name: chains.name,
        pib: chains.pib,
        registrationNumber: chains.registrationNumber,
        status: chains.status,
        createdAt: chains.createdAt,
        logoKey: chains.logoKey,
        contactEmail: chains.contactEmail,
        contactPhone: chains.contactPhone,
        billingEmail: chains.billingEmail,
        bagFee: chains.bagFee,
        monthlyFeePerVenue: chains.monthlyFeePerVenue,
        trialDays: chains.trialDays,
        trialStartMode: chains.trialStartMode,
        trialUntil: chains.trialUntil,
      })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) throw new NotFoundException();

    const venueRows = await this.db
      .select({
        id: venues.id,
        name: venues.name,
        address: venues.address,
        status: venues.status,
        createdAt: venues.createdAt,
      })
      .from(venues)
      .where(and(eq(venues.chainId, chainId), notDeleted(venues)))
      .orderBy(asc(venues.name), asc(venues.id));
    const venueIds = venueRows.map((row) => row.id);

    const since = belgradeDateISO(new Date(now.getTime() - THIRTY_DAYS_MS));
    const outcomeRows = venueIds.length
      ? await this.db
          .select({
            venueId: reservations.venueId,
            collected: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED')::int`,
            autoClosed: sql<number>`count(*) filter (where ${reservations.status} = 'AUTO_CLOSED')::int`,
            noShow: sql<number>`count(*) filter (where ${reservations.status} = 'NO_SHOW')::int`,
          })
          .from(reservations)
          .where(
            and(
              inArray(reservations.venueId, venueIds),
              notDeleted(reservations),
              gte(reservations.date, since),
            ),
          )
          .groupBy(reservations.venueId)
      : [];
    const outcomesByVenue = new Map(
      outcomeRows.map((row) => [row.venueId, row]),
    );

    // All-time dispute counters — same predicates as the anti-fraud Pregled.
    const [disputeAgg] = venueIds.length
      ? await this.db
          .select({
            open: sql<number>`count(*) filter (where ${eq(disputes.status, 'OPEN')})::int`,
            provenFalse: sql<number>`count(*) filter (where ${inArray(
              disputes.status,
              [...PROVEN_FALSE_DISPUTE_STATUSES],
            )})::int`,
          })
          .from(disputes)
          .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
          .where(
            and(inArray(reservations.venueId, venueIds), notDeleted(disputes)),
          )
      : [];

    // Sum of this chain's billing items on the RUNNING period — the number a
    // generated invoice would show today; null (not 0) when nothing is booked.
    const [invoiceAgg] = venueIds.length
      ? await this.db
          .select({
            total: sql<number | null>`sum(${billingItems.amount})::int`,
          })
          .from(billingItems)
          .innerJoin(venues, eq(billingItems.venueId, venues.id))
          .where(
            and(
              inArray(billingItems.venueId, venueIds),
              eq(billingItems.period, billingPeriodOf(now)),
              notDeleted(billingItems),
            ),
          )
      : [];

    const [owner] = await this.db
      .select({
        name: users.name,
        email: users.email,
        passwordSetAt: users.passwordSetAt,
      })
      .from(users)
      .where(
        and(
          eq(users.chainId, chainId),
          eq(users.role, 'CHAIN_OWNER'),
          notDeleted(users),
        ),
      )
      .orderBy(asc(users.createdAt))
      .limit(1);

    const venueCounts: Record<VenueStatus, number> = {
      ACTIVE: 0,
      ONBOARDING: 0,
      SUSPENDED: 0,
      TERMINATED: 0,
    };
    const chainTotals = { collected: 0, autoClosed: 0, noShow: 0 };
    let worstVenue: { id: string; name: string; noShowRate: number } | null =
      null;
    const venueItems = venueRows.map((row) => {
      venueCounts[row.status] += 1;
      const outcome: OutcomeAgg = outcomesByVenue.get(row.id) ?? {
        collected: 0,
        autoClosed: 0,
        noShow: 0,
      };
      chainTotals.collected += outcome.collected;
      chainTotals.autoClosed += outcome.autoClosed;
      chainTotals.noShow += outcome.noShow;
      const rate = noShowRate(outcome);
      if (
        rate !== null &&
        (worstVenue === null || rate > worstVenue.noShowRate)
      ) {
        worstVenue = { id: row.id, name: row.name, noShowRate: rate };
      }
      return {
        id: row.id,
        name: row.name,
        address: row.address,
        status: row.status,
        soldTotal30d: soldCount(outcome),
        noShowRate30d: rate,
        noShowFlagged: isNoShowRedFlag(rate),
        noShowCount30d: outcome.noShow,
        createdAt: row.createdAt,
      };
    });
    const chainRate = noShowRate(chainTotals);

    return {
      chain: {
        id: chain.id,
        name: chain.name,
        pib: chain.pib,
        registrationNumber: chain.registrationNumber,
        status: chain.status,
        createdAt: chain.createdAt,
        // Presign-or-null, same degrade semantics as photos — the storage key
        // itself never crosses the API.
        logoUrl: await presignChainLogo(
          this.storage,
          this.logger,
          chain.logoKey,
          chain.id,
        ),
        contactEmail: chain.contactEmail,
        contactPhone: chain.contactPhone,
        billingEmail: chain.billingEmail,
      },
      kpi: {
        venueCounts,
        soldTotal30d: soldCount(chainTotals),
        noShowCount30d: chainTotals.noShow,
        noShowRate30d: chainRate,
        disputesProvenFalse: disputeAgg?.provenFalse ?? 0,
        disputesOpen: disputeAgg?.open ?? 0,
        currentPeriodInvoiceTotal: invoiceAgg?.total ?? null,
        currentPeriod: billingPeriodOf(now),
        terminationThreshold: TERMINATION_PROVEN_FALSE_DISPUTES,
      },
      redFlag: {
        // The SAME >25% domain rule, applied to the chain-level 30d aggregate.
        above25: isNoShowRedFlag(chainRate),
        worstVenue,
      },
      pricing: await this.pricingBlock(
        chainId,
        { bagFee: chain.bagFee, monthlyFeePerVenue: chain.monthlyFeePerVenue },
        chain.createdAt,
        now,
      ),
      trial: {
        trialDays: chain.trialDays,
        trialStartMode: chain.trialStartMode,
        trialUntil: chain.trialUntil,
      },
      owner: owner ?? null,
      venues: venueItems,
    };
  }

  /**
   * PATCH /admin/chains/:id — edit a chain's identity + contact +
   * billing fields (name, pib, registrationNumber, contactEmail, contactPhone,
   * billingEmail). Pricing and logo keep their dedicated endpoints; the owner's
   * login email is not editable here. 404 on unknown/deleted (the usual convention).
   * A changed PIB is checked against other live chains and 409s on a clash (the
   * same OnboardingConflictError the create path throws). One transaction:
   * guarded update + CHAIN_UPDATE audit ({old, new}). Returns void — the
   * controller re-reads detail, like terminate.
   */
  async update(
    adminId: string,
    chainId: string,
    dto: AdminChainUpdateRequest,
  ): Promise<void> {
    const [chain] = await this.db
      .select({
        id: chains.id,
        name: chains.name,
        pib: chains.pib,
        registrationNumber: chains.registrationNumber,
        contactEmail: chains.contactEmail,
        contactPhone: chains.contactPhone,
        billingEmail: chains.billingEmail,
      })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) throw new NotFoundException();

    // Only re-check uniqueness when the PIB actually changes; self-collision is
    // excluded by `id <> chainId` so re-saving the same PIB always succeeds.
    if (dto.pib !== chain.pib) {
      const [clash] = await this.db
        .select({ id: chains.id })
        .from(chains)
        .where(
          and(
            eq(chains.pib, dto.pib),
            ne(chains.id, chainId),
            notDeleted(chains),
          ),
        );
      if (clash) throw new OnboardingConflictError('PIB_TAKEN');
    }

    await this.db.transaction(async (tx) => {
      // updatedAt is maintained by the schema's $onUpdate — never set by hand.
      // Guarded UPDATE returns the row: if the chain was soft-deleted in the
      // window since the initial SELECT, 0 rows come back — throw so the tx
      // rolls back and no stray CHAIN_UPDATE audit row is written for a no-op.
      const [updated] = await tx
        .update(chains)
        .set({
          name: dto.name,
          pib: dto.pib,
          registrationNumber: dto.registrationNumber,
          contactEmail: dto.contactEmail,
          contactPhone: dto.contactPhone,
          billingEmail: dto.billingEmail,
        })
        .where(and(eq(chains.id, chainId), notDeleted(chains)))
        .returning({ id: chains.id });
      if (!updated) throw new NotFoundException();
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'CHAIN_UPDATE',
        targetType: 'chain',
        targetId: chainId,
        payload: {
          old: {
            name: chain.name,
            pib: chain.pib,
            registrationNumber: chain.registrationNumber,
            contactEmail: chain.contactEmail,
            contactPhone: chain.contactPhone,
            billingEmail: chain.billingEmail,
          },
          new: {
            name: dto.name,
            pib: dto.pib,
            registrationNumber: dto.registrationNumber,
            contactEmail: dto.contactEmail,
            contactPhone: dto.contactPhone,
            billingEmail: dto.billingEmail,
          },
        },
      });
    });

    // No PII in the log line — the audit row carries the field values, the log
    // carries only the action + target.
    this.logger.info(
      { action: 'CHAIN_UPDATE', actorUserId: adminId, targetId: chainId },
      'chain updated',
    );
  }

  /**
   * PATCH /admin/chains/:id/pricing — new values apply from the next invoice:
   * upserts the chain_pricing row for the NEXT billing period; a same-month
   * re-PATCH overwrites that same pending row via the partial unique. One tx:
   * upsert + CHAIN_PRICING_CHANGE audit ({old, new, validFromPeriod}).
   */
  async updatePricing(
    adminId: string,
    chainId: string,
    dto: ChainPricingUpdateRequest,
    now: Date = new Date(),
  ): Promise<ChainPricing> {
    const [chain] = await this.db
      .select({
        id: chains.id,
        bagFee: chains.bagFee,
        monthlyFeePerVenue: chains.monthlyFeePerVenue,
        createdAt: chains.createdAt,
      })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) throw new NotFoundException();

    const validFromPeriod = nextBillingPeriod(now);
    const current = await resolveChainPricing(
      this.db,
      chainId,
      billingPeriodOf(now),
    );

    await this.db.transaction(async (tx) => {
      await tx
        .insert(chainPricing)
        .values({
          chainId,
          feeModel: dto.feeModel,
          bagFee: dto.bagFee,
          bagFeePercentBp: dto.bagFeePercentBp,
          monthlyFeePerVenue: dto.monthlyFeePerVenue,
          validFromPeriod,
          createdBy: adminId,
        })
        .onConflictDoUpdate({
          target: [chainPricing.chainId, chainPricing.validFromPeriod],
          targetWhere: isNull(chainPricing.deletedAt),
          set: {
            feeModel: dto.feeModel,
            bagFee: dto.bagFee,
            bagFeePercentBp: dto.bagFeePercentBp,
            monthlyFeePerVenue: dto.monthlyFeePerVenue,
            createdBy: adminId,
          },
        });
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'CHAIN_PRICING_CHANGE',
        targetType: 'chain',
        targetId: chainId,
        payload: {
          // The audit names the model on both sides, so a FIXED→PERCENT
          // switch is readable without decoding which field is null.
          old: {
            feeModel: current.feeModel,
            bagFee: current.bagFee,
            bagFeePercentBp: current.bagFeePercentBp,
            monthlyFeePerVenue: current.monthlyFeePerVenue,
          },
          new: {
            feeModel: dto.feeModel,
            bagFee: dto.bagFee,
            bagFeePercentBp: dto.bagFeePercentBp,
            monthlyFeePerVenue: dto.monthlyFeePerVenue,
          },
          validFromPeriod,
        },
      });
    });

    this.logger.info(
      {
        action: 'CHAIN_PRICING_CHANGE',
        actorUserId: adminId,
        targetId: chainId,
        validFromPeriod,
        feeModel: dto.feeModel,
      },
      'chain pricing change scheduled',
    );
    return this.pricingBlock(
      chainId,
      { bagFee: chain.bagFee, monthlyFeePerVenue: chain.monthlyFeePerVenue },
      chain.createdAt,
      now,
    );
  }

  /**
   * PATCH /admin/chains/:id/trial — a PLAIN config update, deliberately
   * NOT effective-dated like pricing: the trial config is read at each trial
   * START (venue create / first publish), so a change here affects only FUTURE
   * trial starts — nothing recomputes an existing venue's `trialEndsAt` unless
   * `applyToExistingVenues` explicitly asked for it (a bulk set of the chain's
   * live venues to `trialUntil`, in the SAME transaction, venueIds audited).
   * One tx: guarded update + CHAIN_TRIAL_CHANGE audit ({old, new}).
   */
  async updateTrial(
    adminId: string,
    chainId: string,
    dto: ChainTrialUpdateRequest,
  ): Promise<void> {
    const [chain] = await this.db
      .select({
        trialDays: chains.trialDays,
        trialStartMode: chains.trialStartMode,
        trialUntil: chains.trialUntil,
      })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) throw new NotFoundException();

    const appliedVenueIds = await this.db.transaction(async (tx) => {
      // Guarded like update(): a chain soft-deleted since the SELECT yields 0
      // rows — throw so the tx rolls back without a stray audit row.
      const [updated] = await tx
        .update(chains)
        .set({
          trialDays: dto.trialDays,
          trialStartMode: dto.trialStartMode,
          trialUntil: dto.trialUntil,
        })
        .where(and(eq(chains.id, chainId), notDeleted(chains)))
        .returning({ id: chains.id });
      if (!updated) throw new NotFoundException();

      let venueIds: string[] | undefined;
      if (dto.applyToExistingVenues === true) {
        // The contract refine guarantees a FUTURE dto.trialUntil here.
        // trialStartedAt: COALESCE, same as adjustTrial — a venue whose
        // trigger already fired keeps its original start instant; one that
        // never started gets stamped now so a later first-publish can't
        // restart the trial this bulk-set just gave it.
        const rows = await tx
          .update(venues)
          .set({
            trialEndsAt: dto.trialUntil,
            trialStartedAt: sql`coalesce(${venues.trialStartedAt}, now())`,
          })
          .where(and(eq(venues.chainId, chainId), notDeleted(venues)))
          .returning({ id: venues.id });
        venueIds = rows.map((row) => row.id);
      }

      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'CHAIN_TRIAL_CHANGE',
        targetType: 'chain',
        targetId: chainId,
        payload: {
          old: {
            trialDays: chain.trialDays,
            trialStartMode: chain.trialStartMode,
            trialUntil: chain.trialUntil,
          },
          new: {
            trialDays: dto.trialDays,
            trialStartMode: dto.trialStartMode,
            trialUntil: dto.trialUntil,
          },
          ...(venueIds !== undefined ? { venueIds } : {}),
        },
      });
      return venueIds;
    });

    this.logger.info(
      {
        action: 'CHAIN_TRIAL_CHANGE',
        actorUserId: adminId,
        targetId: chainId,
        appliedVenueCount: appliedVenueIds?.length ?? 0,
      },
      'chain trial config changed',
    );
  }

  /**
   * PATCH /admin/chains/:id/terminate („Raskini ceo lanac") — one transaction:
   * a guarded chain update (already-TERMINATED ⇒ idempotent success without new
   * audits) plus terminating EVERY non-terminated venue through the SAME
   * guarded step the single-venue path uses (VenueService.terminateWithin — one
   * VENUE_TERMINATE audit row each, WITH the venue-terminate reservation cancels +
   * buyer pushes it carries), then one CHAIN_TERMINATE audit row with
   * {reason, venueIds, cancelledReservationCount}.
   *
   * Deliberately NOT done here: no staff offboarding; the serve-gates already
   * refuse SUSPENDED/TERMINATED venues, and owner-panel access is untouched.
   */
  async terminate(
    adminId: string,
    chainId: string,
    req: ChainTerminateRequest,
    now: Date = new Date(),
  ): Promise<void> {
    const outcome = await inTransaction(this.db, async (scope) => {
      const { tx } = scope;
      const updated = await tx
        .update(chains)
        .set({ status: 'TERMINATED' })
        .where(
          and(
            eq(chains.id, chainId),
            ne(chains.status, 'TERMINATED'),
            notDeleted(chains),
          ),
        )
        .returning({ id: chains.id });
      if (updated.length === 0) {
        const [existing] = await tx
          .select({ status: chains.status })
          .from(chains)
          .where(and(eq(chains.id, chainId), notDeleted(chains)));
        if (!existing) throw new NotFoundException();
        // Already TERMINATED — idempotent success, no duplicate audit rows.
        return {
          alreadyTerminated: true as const,
          venueIds: [] as string[],
          cancelledReservationCount: 0,
        };
      }

      const targets = await tx
        .select({ id: venues.id })
        .from(venues)
        .where(
          and(
            eq(venues.chainId, chainId),
            ne(venues.status, 'TERMINATED'),
            notDeleted(venues),
          ),
        );
      let cancelledReservationCount = 0;
      for (const venue of targets) {
        cancelledReservationCount += await this.venues.terminateWithin(
          scope,
          adminId,
          venue.id,
          { reason: req.reason },
          now,
        );
      }
      const venueIds = targets.map((venue) => venue.id);
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'CHAIN_TERMINATE',
        targetType: 'chain',
        targetId: chainId,
        payload: {
          reason: req.reason ?? null,
          venueIds,
          cancelledReservationCount,
        },
      });
      return {
        alreadyTerminated: false as const,
        venueIds,
        cancelledReservationCount,
      };
    });

    this.logger.info(
      {
        action: 'CHAIN_TERMINATE',
        actorUserId: adminId,
        targetId: chainId,
        alreadyTerminated: outcome.alreadyTerminated,
        venueCount: outcome.venueIds.length,
        cancelledReservationCount: outcome.cancelledReservationCount,
      },
      'chain terminated',
    );
  }

  /**
   * POST /admin/chains/:id/logo-upload — presigned upload target
   * for the chain's logo, ADMIN surface. Same constraints and chain-id
   * namespace as the owner path; 404 on unknown/deleted chain.
   */
  async requestLogoUploadTarget(
    chainId: string,
    dto: UploadUrlRequest,
  ): Promise<UploadTargetResponse> {
    await this.assertChainExists(chainId);
    return this.storage.createUploadTarget(
      dto,
      CHAIN_LOGO_CONSTRAINTS,
      chainId,
    );
  }

  /**
   * PATCH /admin/chains/:id/logo — set (verified key) or clear (null) the
   * chain logo. Mirrors the owner-side settings rule: the key must live in
   * THIS chain's namespace, the replaced object is deleted best-effort AFTER
   * the commit, and the change is audited (CHAIN_LOGO_CHANGE). An unchanged
   * key is a no-op — no audit spam, no object churn.
   */
  async updateLogo(
    adminId: string,
    chainId: string,
    dto: AdminChainLogoUpdateRequest,
  ): Promise<AdminChainLogoResponse> {
    const current = await this.assertChainExists(chainId);
    if (dto.logoKey === current.logoKey) {
      return {
        logoUrl: await presignChainLogo(
          this.storage,
          this.logger,
          current.logoKey,
          chainId,
        ),
      };
    }
    if (dto.logoKey !== null) {
      await this.storage.verifyUpload(
        dto.logoKey,
        CHAIN_LOGO_CONSTRAINTS,
        chainId,
      );
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(chains)
        .set({ logoKey: dto.logoKey })
        .where(and(eq(chains.id, chainId), notDeleted(chains)));
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'CHAIN_LOGO_CHANGE',
        targetType: 'chain',
        targetId: chainId,
        payload: { fields: ['logoKey'] },
      });
    });
    // No orphans: the replaced/cleared logo goes away AFTER the commit.
    if (current.logoKey) {
      await deleteChainLogoObject(
        this.storage,
        this.logger,
        current.logoKey,
        chainId,
      );
    }
    this.logger.info(
      { action: 'CHAIN_LOGO_CHANGE', actorUserId: adminId, targetId: chainId },
      'chain logo changed',
    );
    return {
      logoUrl: await presignChainLogo(
        this.storage,
        this.logger,
        dto.logoKey,
        chainId,
      ),
    };
  }

  /** 404 on unknown/deleted chain; returns the current logo key. */
  private async assertChainExists(
    chainId: string,
  ): Promise<{ id: string; logoKey: string | null }> {
    const [chain] = await this.db
      .select({ id: chains.id, logoKey: chains.logoKey })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) throw new NotFoundException();
    return chain;
  }

  /**
   * POST /admin/chains/:id/resend-invite — re-issue the set-password invite
   * for a chain owner who has NOT activated yet (passwordSetAt IS NULL);
   * 409 OWNER_ALREADY_ACTIVE otherwise. Audited (CHAIN_INVITE_RESENT).
   */
  async resendInvite(adminId: string, chainId: string): Promise<void> {
    const owner = await this.firstOwner(chainId);
    if (owner.passwordSetAt !== null) {
      throw new AdminChainError('OWNER_ALREADY_ACTIVE');
    }
    await this.passwordReset.issueFor(owner.id, owner.email, {
      template: 'CHAIN_INVITE',
      chainName: owner.chainName,
    });
    await this.audit.record(this.db, {
      actorUserId: adminId,
      action: 'CHAIN_INVITE_RESENT',
      targetType: 'chain',
      targetId: chainId,
    });
    this.logger.info(
      {
        action: 'CHAIN_INVITE_RESENT',
        actorUserId: adminId,
        targetId: chainId,
      },
      'chain owner invite re-sent',
    );
  }

  /**
   * POST /admin/chains/:id/send-password-reset — a normal reset issued by
   * the admin from the owner card („Pošalji reset lozinke"); works regardless
   * of passwordSetAt. Audited (CHAIN_OWNER_RESET_SENT). Distinct semantics
   * from resend-invite on purpose.
   */
  async sendPasswordReset(adminId: string, chainId: string): Promise<void> {
    const owner = await this.firstOwner(chainId);
    await this.passwordReset.issueFor(owner.id, owner.email, {
      template: 'RESET',
    });
    await this.audit.record(this.db, {
      actorUserId: adminId,
      action: 'CHAIN_OWNER_RESET_SENT',
      targetType: 'chain',
      targetId: chainId,
    });
    this.logger.info(
      {
        action: 'CHAIN_OWNER_RESET_SENT',
        actorUserId: adminId,
        targetId: chainId,
      },
      'chain owner password reset sent',
    );
  }

  /** The chain's first live CHAIN_OWNER; 404 on unknown chain OR ownerless chain. */
  private async firstOwner(chainId: string): Promise<{
    id: string;
    email: string;
    passwordSetAt: Date | null;
    chainName: string;
  }> {
    const [chain] = await this.db
      .select({ id: chains.id, name: chains.name })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!chain) throw new NotFoundException();
    const [owner] = await this.db
      .select({
        id: users.id,
        email: users.email,
        passwordSetAt: users.passwordSetAt,
      })
      .from(users)
      .where(
        and(
          eq(users.chainId, chainId),
          eq(users.role, 'CHAIN_OWNER'),
          notDeleted(users),
        ),
      )
      .orderBy(asc(users.createdAt))
      .limit(1);
    if (!owner) throw new NotFoundException();
    return { ...owner, chainName: chain.name };
  }

  /** current / pending / history for the detail + pricing PATCH response. */
  private async pricingBlock(
    chainId: string,
    fallback: { bagFee: number; monthlyFeePerVenue: number },
    chainCreatedAt: Date,
    now: Date,
  ): Promise<ChainPricing> {
    const rows = await this.db
      .select({
        feeModel: chainPricing.feeModel,
        bagFee: chainPricing.bagFee,
        bagFeePercentBp: chainPricing.bagFeePercentBp,
        monthlyFeePerVenue: chainPricing.monthlyFeePerVenue,
        validFromPeriod: chainPricing.validFromPeriod,
      })
      .from(chainPricing)
      .where(and(eq(chainPricing.chainId, chainId), notDeleted(chainPricing)))
      .orderBy(desc(chainPricing.validFromPeriod));

    const currentPeriod = billingPeriodOf(now);
    // Rows are newest-first: the first row at/before the running period is the
    // current one; the LAST row after it is the nearest pending change (only
    // one can exist in practice — PATCH always writes the next period).
    const current = rows.find(
      (row) => row.validFromPeriod <= currentPeriod,
    ) ?? {
      // Pre-backfill fallback: the chains columns — always FIXED — have
      // applied since creation.
      feeModel: 'FIXED' as const,
      bagFee: fallback.bagFee,
      bagFeePercentBp: null,
      monthlyFeePerVenue: fallback.monthlyFeePerVenue,
      validFromPeriod: billingPeriodOf(chainCreatedAt),
    };
    const pending =
      [...rows].reverse().find((row) => row.validFromPeriod > currentPeriod) ??
      null;
    return {
      current,
      pending,
      history: rows,
      nextPeriod: nextBillingPeriod(now),
    };
  }

  private async venueCountsByChain(
    chainIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (chainIds.length === 0) return new Map();
    const rows = await this.db
      .select({ chainId: venues.chainId, value: count() })
      .from(venues)
      .where(and(inArray(venues.chainId, [...chainIds]), notDeleted(venues)))
      .groupBy(venues.chainId);
    return new Map(rows.map((row) => [row.chainId, row.value]));
  }

  /** Trailing-30-Belgrade-day outcome trio per chain (one grouped pass). */
  private async outcomesByChain(
    chainIds: readonly string[],
    now: Date,
  ): Promise<Map<string, OutcomeAgg>> {
    if (chainIds.length === 0) return new Map();
    const since = belgradeDateISO(new Date(now.getTime() - THIRTY_DAYS_MS));
    const rows = await this.db
      .select({
        chainId: venues.chainId,
        collected: sql<number>`count(*) filter (where ${reservations.status} = 'COLLECTED')::int`,
        autoClosed: sql<number>`count(*) filter (where ${reservations.status} = 'AUTO_CLOSED')::int`,
        noShow: sql<number>`count(*) filter (where ${reservations.status} = 'NO_SHOW')::int`,
      })
      .from(reservations)
      .innerJoin(venues, eq(reservations.venueId, venues.id))
      .where(
        and(
          inArray(venues.chainId, [...chainIds]),
          notDeleted(reservations),
          gte(reservations.date, since),
        ),
      )
      .groupBy(venues.chainId);
    return new Map(rows.map((row) => [row.chainId, row]));
  }
}
