// The per-bag platform fee. THE ONLY place in the system that computes
// the fee amount from a chain's pricing (load-state calls it once, before the
// reservation effects run; apply-effects/billing never know the model).
import type { FeeModel } from './enums';

export interface BagFeePricing {
  readonly feeModel: FeeModel;
  /** Integer minor units; non-null iff feeModel = FIXED. */
  readonly bagFee: number | null;
  /** Basis points (1500 = 15.00 %), 1..10000; non-null iff feeModel = PERCENT. */
  readonly bagFeePercentBp: number | null;
}

const BP_DENOMINATOR = 10_000;

/**
 * Fee for ONE collected bag: FIXED → `bagFee`; PERCENT →
 * `round(price × bp / 10000)` with mathematical half-up rounding to a whole
 * RSD, never below 1 when the percent is positive. `price` is the daily
 * offer's snapshot price at reservation time, never the template's.
 */
export function bagFeeAmount(pricing: BagFeePricing, price: number): number {
  switch (pricing.feeModel) {
    case 'FIXED': {
      if (pricing.bagFee === null) {
        throw new Error('FIXED fee model requires bagFee');
      }
      return pricing.bagFee;
    }
    case 'PERCENT': {
      if (pricing.bagFeePercentBp === null) {
        throw new Error('PERCENT fee model requires bagFeePercentBp');
      }
      // Integer arithmetic only: floor((2·price·bp + denom) / (2·denom)) is
      // exact half-up rounding of price·bp/denom without float division.
      const numerator = price * pricing.bagFeePercentBp;
      const rounded = Math.floor((2 * numerator + BP_DENOMINATOR) / (2 * BP_DENOMINATOR));
      return Math.max(rounded, 1);
    }
    default: {
      const exhaustive: never = pricing.feeModel;
      throw new Error(`unknown fee model: ${String(exhaustive)}`);
    }
  }
}
