import { type DbExecutor } from '@so/db/client';
import { chainPricing, chains } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { type BagFeePricing } from '@so/domain';
import { and, desc, inArray, lte, sql } from 'drizzle-orm';

/**
 * The fee-model triple (`feeModel` + exactly one of `bagFee` /
 * `bagFeePercentBp`) plus the monthly base. The per-bag amount is NEVER read
 * off `bagFee` directly — callers go through `bagFeeAmount(pricing, price)`.
 */
export interface ResolvedChainPricing extends BagFeePricing {
  readonly monthlyFeePerVenue: number;
  /** The pricing row's period, or the chain-columns fallback marker (null). */
  readonly validFromPeriod: string | null;
}

/**
 * Effective-dated pricing resolution: the fee set that applies to
 * billing period P is the chain_pricing row with the GREATEST
 * validFromPeriod <= P; a chain without any such row (pre-backfill shape)
 * falls back to the legacy `chains` columns. `YYYY-MM` compares
 * lexicographically = chronologically, so this is a plain SQL `<=`.
 *
 * There is NO promotion cron — a pending next-period row simply starts winning
 * this lookup once the period rolls over. Both billing read paths (bag-fee at
 * collection time in load-state.ts, monthly fee in invoice generation) resolve
 * through here; already-booked billing items are never touched.
 */
export async function resolveChainPricing(
  db: DbExecutor,
  chainId: string,
  period: string,
): Promise<ResolvedChainPricing> {
  const resolved = await resolveChainPricingMany(db, [chainId], period);
  const pricing = resolved.get(chainId);
  if (!pricing) {
    throw new Error(`chain ${chainId} not found while resolving pricing`);
  }
  return pricing;
}

/** Batch variant for list/aggregate pages: one query per table, not per chain. */
export async function resolveChainPricingMany(
  db: DbExecutor,
  chainIds: readonly string[],
  period: string,
): Promise<Map<string, ResolvedChainPricing>> {
  const result = new Map<string, ResolvedChainPricing>();
  if (chainIds.length === 0) return result;

  // Legacy fallback first; a pricing row (below) overwrites it.
  const fallbackRows = await db
    .select({
      chainId: chains.id,
      bagFee: chains.bagFee,
      monthlyFeePerVenue: chains.monthlyFeePerVenue,
    })
    .from(chains)
    .where(inArray(chains.id, [...chainIds]));
  for (const row of fallbackRows) {
    // The legacy chains columns are always a FIXED model.
    result.set(row.chainId, {
      feeModel: 'FIXED',
      bagFee: row.bagFee,
      bagFeePercentBp: null,
      monthlyFeePerVenue: row.monthlyFeePerVenue,
      validFromPeriod: null,
    });
  }

  // DISTINCT ON picks the greatest validFromPeriod <= period per chain.
  const pricingRows = await db
    .selectDistinctOn([chainPricing.chainId], {
      chainId: chainPricing.chainId,
      feeModel: chainPricing.feeModel,
      bagFee: chainPricing.bagFee,
      bagFeePercentBp: chainPricing.bagFeePercentBp,
      monthlyFeePerVenue: chainPricing.monthlyFeePerVenue,
      validFromPeriod: chainPricing.validFromPeriod,
    })
    .from(chainPricing)
    .where(
      and(
        inArray(chainPricing.chainId, [...chainIds]),
        lte(chainPricing.validFromPeriod, period),
        notDeleted(chainPricing),
      ),
    )
    .orderBy(
      chainPricing.chainId,
      desc(chainPricing.validFromPeriod),
      // Deterministic tiebreak (the partial unique makes duplicates impossible
      // among live rows; deleted rows are filtered out above).
      desc(sql`${chainPricing.createdAt}`),
    );
  for (const row of pricingRows) {
    result.set(row.chainId, {
      feeModel: row.feeModel,
      bagFee: row.bagFee,
      bagFeePercentBp: row.bagFeePercentBp,
      monthlyFeePerVenue: row.monthlyFeePerVenue,
      validFromPeriod: row.validFromPeriod,
    });
  }
  return result;
}
