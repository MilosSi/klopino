import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { isBillingPeriod, timestamps } from './_shared';
import { chains } from './chain';
import { feeModelEnum } from './enums';

/**
 * Effective-dated per-chain pricing. A PATCH on the admin panel
 * upserts the row for the NEXT billing period („Nove vrednosti važe od sledeće
 * fakture"); billing resolves the fee for period P as the row with the GREATEST
 * validFromPeriod <= P, falling back to the legacy `chains` columns (no cron —
 * resolution happens at read time). Rows are append-only history: editing the
 * pending period again overwrites that same pending row via the partial unique.
 */
export const chainPricing = pgTable(
  'chain_pricing',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    chainId: uuid('chain_id')
      .notNull()
      .references(() => chains.id, { onDelete: 'cascade' }),
    // Exactly one of bagFee (FIXED) / bagFeePercentBp (PERCENT) is
    // set — enforced by the CHECK below AND the contracts superRefine.
    feeModel: feeModelEnum('fee_model').notNull().default('FIXED'),
    // Integer minor units — same rules as the chains columns. NULL for PERCENT.
    bagFee: integer('bag_fee'),
    // Basis points (1500 = 15.00 %), 1..10000. NULL for FIXED.
    bagFeePercentBp: integer('bag_fee_percent_bp'),
    monthlyFeePerVenue: integer('monthly_fee_per_venue').notNull(),
    // `YYYY-MM`, same format as billingPeriodOf — lexicographic order IS
    // chronological order, so `<=` comparisons work directly in SQL.
    validFromPeriod: text('valid_from_period').notNull(),
    // The admin who set these values; null for backfilled/onboarding rows.
    createdBy: text('created_by'),
    ...timestamps(),
  },
  (t) => [
    // One live row per (chain, period) — the PATCH upsert's conflict target.
    uniqueIndex('chain_pricing_chain_period_unique')
      .on(t.chainId, t.validFromPeriod)
      .where(sql`${t.deletedAt} is null`),
    index('chain_pricing_chain_id_idx').on(t.chainId),
    check(
      'chain_pricing_fee_model_shape',
      sql`(${t.feeModel} = 'FIXED' AND ${t.bagFee} IS NOT NULL AND ${t.bagFee} > 0 AND ${t.bagFeePercentBp} IS NULL) OR (${t.feeModel} = 'PERCENT' AND ${t.bagFeePercentBp} BETWEEN 1 AND 10000 AND ${t.bagFee} IS NULL)`,
    ),
    check('chain_pricing_monthly_fee_positive', sql`${t.monthlyFeePerVenue} > 0`),
    check('chain_pricing_period_format', isBillingPeriod(t.validFromPeriod)),
  ],
);
