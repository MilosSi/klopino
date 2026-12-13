import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminInvoiceStatement, AdminStatementLine } from '@so/contracts';
import type { DbClient, DbExecutor } from '@so/db/client';
import {
  billingItems,
  chains,
  disputes,
  invoices,
  reservations,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { disputeDisplayCode, invoiceDueAt } from '@so/domain';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { DB_CLIENT } from '../db/db.module';
import { resolveChainPricing } from './chain-pricing';
import { InvoiceService } from './invoice.service';

/** Per-invoice aggregates over its chain+period billing items. */
export interface InvoiceAgg {
  readonly bagCount: number;
  readonly feeSum: number;
  readonly baseSum: number;
  readonly correctionSum: number;
}

export const ZERO_AGG: InvoiceAgg = {
  bagCount: 0,
  feeSum: 0,
  baseSum: 0,
  correctionSum: 0,
};

/**
 * The per-type FILTER aggregates over billing_items — the single
 * source for the admin invoice list rows AND the current-period projection.
 * A correction (buyer-win dispute) counts as a collected bag, so `bagCount`
 * includes both BAG_FEE and DISPUTE_CORRECTION.
 */
export const billingAgg = {
  bagCount: () =>
    sql<number>`count(*) filter (where ${billingItems.type} in ('BAG_FEE', 'DISPUTE_CORRECTION'))::int`,
  feeSum: () =>
    sql<number>`coalesce(sum(${billingItems.amount}) filter (where ${billingItems.type} in ('BAG_FEE', 'DISPUTE_CORRECTION')), 0)::int`,
  baseSum: () =>
    sql<number>`coalesce(sum(${billingItems.amount}) filter (where ${billingItems.type} = 'MONTHLY_FEE'), 0)::int`,
  correctionSum: () =>
    sql<number>`coalesce(sum(${billingItems.amount}) filter (where ${billingItems.type} = 'DISPUTE_CORRECTION_REVERSAL'), 0)::int`,
} as const;

/**
 * OPEN (not soft-deleted) disputes per
 * chain, across the chain's venues, in ONE grouped query. A correction books
 * into the period of RESOLUTION, so a dispute still open when the invoice
 * is issued lands on a later invoice — the issue dialog surfaces the count as
 * a reminder. Chains absent from the map have zero.
 */
export async function openDisputeCountByChain(
  db: DbExecutor,
  chainIds: readonly string[],
): Promise<Map<string, number>> {
  if (chainIds.length === 0) return new Map();
  const rows = await db
    .select({ chainId: venues.chainId, count: count() })
    .from(disputes)
    .innerJoin(reservations, eq(disputes.reservationId, reservations.id))
    .innerJoin(venues, eq(reservations.venueId, venues.id))
    .where(
      and(
        inArray(venues.chainId, [...chainIds]),
        eq(disputes.status, 'OPEN'),
        notDeleted(disputes),
      ),
    )
    .groupBy(venues.chainId);
  return new Map(rows.map((row) => [row.chainId, row.count]));
}

/**
 * The invoice statement projection :
 * items grouped into BAGS-per-venue / one MONTHLY row / one CORRECTION row per
 * reversal, plus the control block re-running the SAME sum the generation
 * uses. ONE source — the admin desk, the PDF generator and the owner download
 * all read this; none re-does the math.
 */
@Injectable()
export class InvoiceStatementService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly invoices: InvoiceService,
  ) {}

  /**
   * All reads share ONE snapshot (REPEATABLE READ, read-only): under the
   * default READ COMMITTED every statement sees its own snapshot, so the
   * stored total, the lines and the recompute could each read a different
   * world — control.matches would then be a cross-query artifact (a phantom
   * mismatch while a concurrent recompute/generation commits mid-request).
   * A single snapshot makes the control verdict consistent by construction.
   */
  async statement(
    invoiceId: string,
    now: Date = new Date(),
  ): Promise<AdminInvoiceStatement> {
    return this.db.transaction((tx) => this.statementIn(tx, invoiceId, now), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  private async statementIn(
    tx: DbExecutor,
    invoiceId: string,
    now: Date,
  ): Promise<AdminInvoiceStatement> {
    const [inv] = await tx
      .select({
        id: invoices.id,
        chainId: invoices.chainId,
        chainName: chains.name,
        chainPib: chains.pib,
        chainRegistrationNumber: chains.registrationNumber,
        period: invoices.period,
        total: invoices.total,
        status: invoices.status,
        number: invoices.number,
        issuedAt: invoices.issuedAt,
        paidAt: invoices.paidAt,
      })
      .from(invoices)
      .innerJoin(chains, eq(invoices.chainId, chains.id))
      .where(and(eq(invoices.id, invoiceId), notDeleted(invoices)));
    if (!inv) throw new NotFoundException();

    // Every chain+period item with its venue name and (for reversals) the
    // reservation code + live dispute behind it. Venue liveness is NOT
    // filtered — the lines must add up to the same money the generation sums.
    const itemRows = await tx
      .select({
        type: billingItems.type,
        amount: billingItems.amount,
        venueId: billingItems.venueId,
        venueName: venues.name,
        reservationCode: reservations.code,
        disputeId: disputes.id,
      })
      .from(billingItems)
      .innerJoin(venues, eq(billingItems.venueId, venues.id))
      .leftJoin(reservations, eq(billingItems.reservationId, reservations.id))
      .leftJoin(
        disputes,
        and(eq(disputes.reservationId, reservations.id), notDeleted(disputes)),
      )
      .where(
        and(
          eq(venues.chainId, inv.chainId),
          eq(billingItems.period, inv.period),
          notDeleted(billingItems),
        ),
      )
      .orderBy(asc(venues.name), asc(billingItems.id));

    const bagsByVenue = new Map<
      string,
      { venueName: string; count: number; amount: number }
    >();
    const monthly = { venueCount: 0, amount: 0 };
    const corrections: AdminStatementLine[] = [];
    const agg = { ...ZERO_AGG };
    for (const row of itemRows) {
      switch (row.type) {
        case 'BAG_FEE':
        case 'DISPUTE_CORRECTION': {
          const bucket = bagsByVenue.get(row.venueId) ?? {
            venueName: row.venueName,
            count: 0,
            amount: 0,
          };
          bucket.count += 1;
          bucket.amount += row.amount;
          bagsByVenue.set(row.venueId, bucket);
          agg.bagCount += 1;
          agg.feeSum += row.amount;
          break;
        }
        case 'MONTHLY_FEE': {
          monthly.venueCount += 1;
          monthly.amount += row.amount;
          agg.baseSum += row.amount;
          break;
        }
        case 'DISPUTE_CORRECTION_REVERSAL': {
          corrections.push({
            kind: 'CORRECTION',
            amount: row.amount,
            reservationCode: row.reservationCode ?? null,
            disputeCode:
              row.disputeId === null ? null : disputeDisplayCode(row.disputeId),
            label: row.disputeId === null ? 'OTHER' : 'DISPUTE',
          });
          agg.correctionSum += row.amount;
          break;
        }
        default: {
          const exhaustive: never = row.type;
          throw new Error(`unhandled billing item type ${String(exhaustive)}`);
        }
      }
    }

    // Effective per-unit price only when it is exact — mixed-price groups
    // (a mid-month pricing change) show no unit fee rather than a lying average.
    const unitFeeOf = (amount: number, units: number): number | null =>
      units > 0 && amount % units === 0 ? amount / units : null;

    // The period's fee model rides on every BAGS line — a PERCENT
    // group's unitFee is usually null (mixed offer prices), and the PDF prints
    // „15 %" in the unit column instead of a misleading „—".
    const pricing = await resolveChainPricing(tx, inv.chainId, inv.period);

    const lines: AdminStatementLine[] = [
      ...[...bagsByVenue.entries()].map(
        ([venueId, bucket]): AdminStatementLine => ({
          kind: 'BAGS',
          venueId,
          venueName: bucket.venueName,
          count: bucket.count,
          unitFee: unitFeeOf(bucket.amount, bucket.count),
          amount: bucket.amount,
          feeModel: pricing.feeModel,
          percentBp: pricing.bagFeePercentBp,
        }),
      ),
      ...(monthly.venueCount > 0
        ? [
            {
              kind: 'MONTHLY',
              venueCount: monthly.venueCount,
              unitFee: unitFeeOf(monthly.amount, monthly.venueCount),
              amount: monthly.amount,
            } satisfies AdminStatementLine,
          ]
        : []),
      ...corrections,
    ];

    const [venueCounted] = await tx
      .select({ count: count() })
      .from(venues)
      .where(and(eq(venues.chainId, inv.chainId), notDeleted(venues)));
    const venueCount = venueCounted?.count ?? 0;
    const openDisputeCount =
      (await openDisputeCountByChain(tx, [inv.chainId])).get(inv.chainId) ?? 0;

    // The invoice-total invariant, re-run through the SAME extracted sum the generation
    // uses — `matches: false` is the admin's visible red flag.
    const recomputed = await this.invoices.recomputeTotal(
      inv.chainId,
      inv.period,
      tx,
    );

    return {
      invoice: {
        id: inv.id,
        chainId: inv.chainId,
        chainName: inv.chainName,
        venueCount,
        period: inv.period,
        bagCount: agg.bagCount,
        feeSum: agg.feeSum,
        baseSum: agg.baseSum,
        correctionSum: agg.correctionSum,
        total: inv.total,
        status: inv.status,
        number: inv.number,
        issuedAt: inv.issuedAt,
        paidAt: inv.paidAt,
        dueAt: invoiceDueAt(inv.issuedAt),
        openDisputeCount,
      },
      chain: {
        id: inv.chainId,
        name: inv.chainName,
        pib: inv.chainPib,
        registrationNumber: inv.chainRegistrationNumber,
        venueCount,
      },
      lines,
      control: {
        stored: inv.total,
        recomputed,
        matches: inv.total === recomputed,
        computedAt: now,
      },
    };
  }
}
