import type { ChainFeeModelFields, FeeModel } from '@so/contracts';
import { bpToPercentInput, parsePercentToBp, parsePositiveInt } from '../../lib/bag-fee';

export type { FeeModel };

/** Platform default (O3): a new chain starts FIXED at 80 RSD. */
export const DEFAULT_BAG_FEE_INPUT = '80';

/**
 * The bag-fee editor state: the active model plus the text typed for EACH
 * model. Switching models only flips `feeModel` — the other model's text is
 * kept, so toggling Procenat → Fiksno out of curiosity never silently replaces
 * a chain's 50 RSD with a default. Kept as text until submit — the bp
 * conversion happens once, at the edge (`toFeeModelFields`).
 */
export interface BagFeeInput {
  feeModel: FeeModel;
  values: Record<FeeModel, string>;
}

/** The text of the active model. */
export function bagFeeValue(input: BagFeeInput): string {
  return input.values[input.feeModel];
}

/** A fresh new-chain editor: FIXED 80 (the platform default), PERCENT empty. */
export function defaultBagFeeInput(): BagFeeInput {
  return { feeModel: 'FIXED', values: { FIXED: DEFAULT_BAG_FEE_INPUT, PERCENT: '' } };
}

/**
 * Editor state for an existing chain: the active model + text come from
 * `prefill` (the pending row when a change is scheduled, else current); the
 * OTHER model's text is seeded from `current` when it is of that model, so a
 * switch restores the chain's real value rather than a default.
 */
export function bagFeeInputFrom(
  prefill: ChainFeeModelFields,
  current: ChainFeeModelFields,
  language: string,
): BagFeeInput {
  const values: Record<FeeModel, string> = { FIXED: '', PERCENT: '' };
  for (const row of [current, prefill]) {
    switch (row.feeModel) {
      case 'FIXED':
        values.FIXED = row.bagFee === null ? '' : String(row.bagFee);
        break;
      case 'PERCENT':
        values.PERCENT =
          row.bagFeePercentBp === null ? '' : bpToPercentInput(row.bagFeePercentBp, language);
        break;
      default: {
        const exhaustive: never = row.feeModel;
        return exhaustive;
      }
    }
  }
  return { feeModel: prefill.feeModel, values };
}

/**
 * Text → the either/or wire shape, or `null` while the active text
 * is not valid for its model (FIXED: positive integer RSD; PERCENT: 0,01–100 %,
 * ≤ 2 decimals, comma or dot).
 */
export function toFeeModelFields(input: BagFeeInput): ChainFeeModelFields | null {
  const value = bagFeeValue(input);
  switch (input.feeModel) {
    case 'FIXED': {
      const bagFee = parsePositiveInt(value);
      return bagFee === null ? null : { feeModel: 'FIXED', bagFee, bagFeePercentBp: null };
    }
    case 'PERCENT': {
      const bagFeePercentBp = parsePercentToBp(value);
      return bagFeePercentBp === null
        ? null
        : { feeModel: 'PERCENT', bagFee: null, bagFeePercentBp };
    }
    default: {
      const exhaustive: never = input.feeModel;
      return exhaustive;
    }
  }
}
