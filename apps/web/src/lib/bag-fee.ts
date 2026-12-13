/**
 * Per-chain bag-fee model display helpers (FIXED amount | PERCENT of
 * the offer price). The API stores percents in basis points (1500 = 15,00 %);
 * the ONLY conversion the web does is bp ↔ percent for display/input.
 * The fee maths itself (`round(price × bp / 10000)`) lives in `@so/domain`.
 */
import type { ChainFeeModelFields } from '@so/contracts';
import { EM_DASH, formatPrice, localeTag } from './format';

/** `15` / `12,5` / `0,01` — the percent number, ≤ 2 decimals, no trailing zeros. */
export function formatPercentBpNumber(bp: number, language: string): string {
  return new Intl.NumberFormat(localeTag(language), {
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(bp / 100);
}

/** `15 %` / `12,5 %` — a percent with the spaced unit. */
export function formatPercentBp(bp: number, language: string): string {
  return `${formatPercentBpNumber(bp, language)} %`;
}

/**
 * One shape → one string: `80 RSD` for FIXED, `15 %` for PERCENT. A row whose
 * value is missing for its model renders the em-dash (never `NaN`/`null`).
 */
export function formatBagFee(fields: ChainFeeModelFields, language: string): string {
  switch (fields.feeModel) {
    case 'FIXED':
      return fields.bagFee === null ? EM_DASH : formatPrice(fields.bagFee, language);
    case 'PERCENT':
      return fields.bagFeePercentBp === null
        ? EM_DASH
        : formatPercentBp(fields.bagFeePercentBp, language);
    default: {
      const exhaustive: never = fields.feeModel;
      return String(exhaustive);
    }
  }
}

const PERCENT_INPUT = /^(\d{1,3})(?:[.,](\d{1,2}))?$/;

/**
 * Percent text (`12,5` / `12.5`, ≤ 2 decimals, comma OR dot) → basis points
 * (1250), or `null` when malformed or outside 0,01–100 %. Integer string
 * arithmetic — no float rounding on the way to the wire.
 */
export function parsePercentToBp(value: string): number | null {
  const match = PERCENT_INPUT.exec(value.trim());
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = (match[2] ?? '').padEnd(2, '0');
  const bp = whole * 100 + Number(fraction);
  return bp >= 1 && bp <= 10000 ? bp : null;
}

/** bp → the text to prefill into the percent input (locale decimal separator). */
export function bpToPercentInput(bp: number, language: string): string {
  return formatPercentBpNumber(bp, language);
}

/** `80` → 80; anything that is not a positive integer (RSD amounts) → `null`. */
export function parsePositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
