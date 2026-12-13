import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type DbClient, type DbExecutor } from '@so/db/client';
import { billingItems, chains, invoices, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import type {
  BillingItemResponse,
  InvoiceResponse,
  StatementResponse,
} from '@so/contracts';
import {
  billingPeriodOf,
  formatInvoiceNumber,
  invoiceNumberYearOf,
  monthlyFeeWaivedFor,
} from '@so/domain';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT } from '../db/db.module';
import { accessibleVenueIds } from '../staff/access';
import { billableVenuesFor, isBillableVenue } from './billable-venues';
import { resolveChainPricing } from './chain-pricing';

type InvoiceRow = typeof invoices.$inferSelect;

/** How many times a lost number race is retried before giving up loudly. */
const NUMBER_ASSIGN_MAX_ATTEMPTS = 3;

/** True when the error chain contains a Postgres unique violation on `index`. */
function isUniqueViolation(error: unknown, index: string): boolean {
  for (
    let current: unknown = error;
    typeof current === 'object' && current !== null;
    current = (current as { cause?: unknown }).cause
  ) {
    const pg = current as { code?: unknown; constraint_name?: unknown };
    if (pg.code === '23505' && pg.constraint_name === index) return true;
  }
  return false;
}

/**
 * Outcome of a guarded status transition. `updated` is true ONLY when THIS
 * call's guarded UPDATE moved the row — the caller's side effects (audit row,
 * owner mail) key off it. Deriving "did it transition" from a pre-read instead
 * would race: two concurrent calls both read DRAFT, one wins the UPDATE, yet
 * both would think they transitioned and double-audit/double-mail.
 */
export interface InvoiceTransitionOutcome {
  row: InvoiceRow;
  updated: boolean;
}

@Injectable()
export class InvoiceService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InvoiceService.name);
  }

  /**
   * Generate the month's DRAFT invoices (one per chain) in a single transaction.
   * First a MONTHLY_FEE item per billable venue (ACTIVE at generation OR had
   * any billing item in the period), then sum each chain's items into a DRAFT
   * invoice via upsert. Idempotent and concurrency-safe: the monthly-fee partial
   * unique + onConflictDoNothing and the invoice onConflictDoUpdate mean a
   * double-fire creates nothing new and never throws; an ISSUED invoice is frozen
   * (the upsert's setWhere only recomputes DRAFT rows).
   */
  async generateDraftFor(
    period: string,
  ): Promise<{ invoices: number; monthlyFeeItems: number }> {
    this.logger.info({ period }, 'invoice generation started');

    const result = await this.db.transaction(async (tx) => {
      // Billable set + resolved fees — the shared helper (billable-venues)
      // also backs the admin projection, so both always book/preview the same.
      const billable = await billableVenuesFor(tx, period);

      let monthlyFeeItems = 0;
      for (const venue of billable) {
        const inserted = await tx
          .insert(billingItems)
          .values({
            venueId: venue.venueId,
            type: 'MONTHLY_FEE',
            amount: venue.monthlyFee,
            period,
          })
          .onConflictDoNothing()
          .returning({ id: billingItems.id });
        if (inserted.length > 0) {
          monthlyFeeItems += 1;
        }
      }

      // Per chain: sum the period's items (now including monthly fees) → upsert a
      // DRAFT invoice. onConflictDoUpdate over the (chain_id, period) partial
      // index never throws on a double-fire; setWhere keeps ISSUED rows frozen.
      const totals = await this.chainPeriodTotals(tx, period);

      let invoiceCount = 0;
      for (const { chainId, total } of totals) {
        const upserted = await tx
          .insert(invoices)
          .values({ chainId, period, total })
          .onConflictDoUpdate({
            target: [invoices.chainId, invoices.period],
            targetWhere: isNull(invoices.deletedAt),
            set: { total },
            setWhere: eq(invoices.status, 'DRAFT'),
          })
          .returning({ id: invoices.id });
        if (upserted.length > 0) {
          invoiceCount += 1;
        }
      }
      return { invoices: invoiceCount, monthlyFeeItems };
    });

    this.logger.info({ period, ...result }, 'invoice generation finished');
    return result;
  }

  /**
   * THE invariant sum — `sum(billing_items for chain+period)` — extracted so
   * generation, the issue guard, the recompute endpoint and the statement
   * control block all run the SAME SQL (single source; they can never drift).
   */
  async chainPeriodTotals(
    ex: DbExecutor,
    period: string,
    chainId?: string,
  ): Promise<Array<{ chainId: string; total: number }>> {
    const conditions = [
      eq(billingItems.period, period),
      notDeleted(billingItems),
    ];
    if (chainId !== undefined) {
      conditions.push(eq(venues.chainId, chainId));
    }
    return ex
      .select({
        chainId: venues.chainId,
        total: sql<number>`coalesce(sum(${billingItems.amount}), 0)::int`,
      })
      .from(billingItems)
      .innerJoin(venues, eq(billingItems.venueId, venues.id))
      .where(and(...conditions))
      .groupBy(venues.chainId);
  }

  /** The recomputed total for ONE chain+period (0 when no items exist). */
  async recomputeTotal(
    chainId: string,
    period: string,
    executor?: DbExecutor,
  ): Promise<number> {
    const rows = await this.chainPeriodTotals(
      executor ?? this.db,
      period,
      chainId,
    );
    return rows[0]?.total ?? 0;
  }

  /**
   * The next free sequence for `year` — max over every stored `SO-{seq}/{year}`
   * plus one. Soft-deleted rows deliberately count (their numbers stay burned).
   * Race safety comes from the unique index + retry in markIssued, not here.
   */
  private async nextInvoiceSeq(ex: DbExecutor, year: number): Promise<number> {
    const [row] = await ex
      .select({
        max: sql<number>`coalesce(max((substring(${invoices.number} from '^SO-([0-9]+)/'))::int), 0)::int`,
      })
      .from(invoices)
      .where(sql`${invoices.number} like ${`SO-%/${year}`}`);
    return (row?.max ?? 0) + 1;
  }

  /** Invoices for a chain. The caller must own the chain — enforced in the controller (@Roles CHAIN_OWNER + chainId === session). */
  async listForChain(chainId: string): Promise<InvoiceResponse[]> {
    return this.db
      .select({
        id: invoices.id,
        chainId: invoices.chainId,
        period: invoices.period,
        total: invoices.total,
        status: invoices.status,
        number: invoices.number,
        issuedAt: invoices.issuedAt,
        paidAt: invoices.paidAt,
      })
      .from(invoices)
      .where(and(eq(invoices.chainId, chainId), notDeleted(invoices)));
  }

  /**
   * A venue's statement for a period, scoped to the caller's venues (else 404):
   * the booked items + the monthly fee the NEXT generation will add for this
   * period (the screen answers "how much will I pay", so the projection
   * uses the SAME billable rule as generateDraftFor — operational now OR any
   * activity in the period; null for past periods or once the fee is booked).
   */
  async statementFor(
    venueId: string,
    userId: string,
    period: string,
    now: Date = new Date(),
  ): Promise<StatementResponse> {
    const ids = await accessibleVenueIds(this.db, userId);
    if (!ids.includes(venueId)) {
      throw new NotFoundException();
    }
    const items = await this.db
      .select({
        id: billingItems.id,
        venueId: billingItems.venueId,
        reservationId: billingItems.reservationId,
        type: billingItems.type,
        amount: billingItems.amount,
        period: billingItems.period,
      })
      .from(billingItems)
      .where(
        and(
          eq(billingItems.venueId, venueId),
          eq(billingItems.period, period),
          notDeleted(billingItems),
        ),
      );

    return {
      items,
      projectedMonthlyFee: await this.projectedMonthlyFee(
        venueId,
        period,
        items,
        now,
      ),
    };
  }

  /** The fee generateDraftFor WILL book for this period — or null. */
  private async projectedMonthlyFee(
    venueId: string,
    period: string,
    items: BillingItemResponse[],
    now: Date,
  ): Promise<number | null> {
    // Only the running period projects; the past is fully booked history.
    if (period !== billingPeriodOf(now)) return null;
    if (items.some((item) => item.type === 'MONTHLY_FEE')) return null;

    const [venue] = await this.db
      .select({
        status: venues.status,
        deactivated: venues.deactivated,
        createdAt: venues.createdAt,
        chainId: venues.chainId,
        trialEndsAt: venues.trialEndsAt,
        trialStartedAt: venues.trialStartedAt,
        chainTrialDays: chains.trialDays,
        chainTrialUntil: chains.trialUntil,
      })
      .from(venues)
      .innerJoin(chains, and(eq(venues.chainId, chains.id), notDeleted(chains)))
      .where(and(eq(venues.id, venueId), notDeleted(venues)));
    if (!venue) return null;

    // The SAME monthlyFeeWaivedFor rule billableVenuesFor
    // applies — the projection must equal what the next
    // generation will actually book, including for a venue whose trial has
    // not started yet (both markers null), which defers to the chain's
    // trial config.
    if (
      monthlyFeeWaivedFor(
        {
          trialEndsAt: venue.trialEndsAt,
          trialStartedAt: venue.trialStartedAt,
        },
        { trialDays: venue.chainTrialDays, trialUntil: venue.chainTrialUntil },
        period,
      )
    ) {
      return null;
    }
    if (!isBillableVenue(venue, period, items.length > 0)) return null;
    // Same resolution as generateDraftFor — the projection must equal what the
    // next generation will actually book for this period.
    const pricing = await resolveChainPricing(this.db, venue.chainId, period);
    return pricing.monthlyFeePerVenue;
  }

  /**
   * Issue an invoice (DRAFT → ISSUED). Atomic (status guarded in the WHERE) and
   * idempotent: re-issuing an ISSUED invoice is a no-op that returns it with
   * `updated: false`; PAID/OVERDUE is a conflict; a missing invoice is a 404.
   * An optional executor allows callers to compose this inside a DB transaction.
   *
   * The legal document number `SO-{redni}/{godina}` is assigned in the
   * SAME guarded UPDATE: next-in-year is read (max+1 over existing numbers,
   * soft-deleted included — a number is never reused), and a concurrent issue
   * that grabs the same number trips the `invoices_number_unique` index. The
   * attempt runs in a savepoint (`ex.transaction`), so a lost race rolls back
   * only the attempt and retries with a fresh read — never the caller's tx.
   */
  async markIssued(
    invoiceId: string,
    now: Date = new Date(),
    executor?: DbExecutor,
  ): Promise<InvoiceTransitionOutcome> {
    const ex = executor ?? this.db;
    const year = invoiceNumberYearOf(now);
    let issued: InvoiceRow | undefined;
    for (let attempt = 1; ; attempt += 1) {
      try {
        issued = await ex.transaction(async (tx) => {
          const number = formatInvoiceNumber(
            await this.nextInvoiceSeq(tx, year),
            year,
          );
          const [row] = await tx
            .update(invoices)
            .set({ status: 'ISSUED', issuedAt: now, number })
            .where(
              and(
                eq(invoices.id, invoiceId),
                eq(invoices.status, 'DRAFT'),
                notDeleted(invoices),
              ),
            )
            .returning();
          return row;
        });
        break;
      } catch (error) {
        if (
          attempt < NUMBER_ASSIGN_MAX_ATTEMPTS &&
          isUniqueViolation(error, 'invoices_number_unique')
        ) {
          this.logger.warn(
            { invoiceId, year, attempt },
            'invoice number race lost — retrying with a fresh sequence read',
          );
          continue;
        }
        throw error;
      }
    }
    if (issued) {
      return { row: issued, updated: true };
    }
    const [existing] = await ex
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), notDeleted(invoices)));
    if (!existing) {
      throw new NotFoundException();
    }
    if (existing.status === 'ISSUED') {
      return { row: existing, updated: false }; // idempotent no-op
    }
    throw new ConflictException(`invoice is ${existing.status}, cannot issue`);
  }

  /**
   * Mark an invoice as paid (ISSUED → PAID). Atomic (status guarded in the
   * WHERE) and idempotent: re-marking a PAID invoice is a no-op that returns it
   * with `updated: false`; DRAFT/OVERDUE is a conflict; a missing invoice is a
   * 404. An optional executor allows callers to compose this inside a DB
   * transaction.
   */
  async markPaid(
    invoiceId: string,
    now: Date = new Date(),
    executor?: DbExecutor,
  ): Promise<InvoiceTransitionOutcome> {
    const ex = executor ?? this.db;
    const [paid] = await ex
      .update(invoices)
      .set({ status: 'PAID', paidAt: now })
      .where(
        and(
          eq(invoices.id, invoiceId),
          eq(invoices.status, 'ISSUED'),
          notDeleted(invoices),
        ),
      )
      .returning();
    if (paid) {
      return { row: paid, updated: true };
    }
    const [existing] = await ex
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), notDeleted(invoices)));
    if (!existing) {
      throw new NotFoundException();
    }
    if (existing.status === 'PAID') {
      return { row: existing, updated: false }; // idempotent no-op
    }
    throw new ConflictException(
      `invoice is ${existing.status}, cannot mark paid`,
    );
  }
}
