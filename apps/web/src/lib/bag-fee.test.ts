import { describe, expect, it } from 'vitest';
import {
  bpToPercentInput,
  formatBagFee,
  formatPercentBp,
  formatPercentBpNumber,
  parsePercentToBp,
  parsePositiveInt,
} from './bag-fee';

describe('formatPercentBpNumber / formatPercentBp (bp → percent, ≤2 decimals, no trailing zeros)', () => {
  it('renders whole percents without decimals', () => {
    expect(formatPercentBpNumber(1500, 'sr')).toBe('15');
    expect(formatPercentBp(1500, 'sr')).toBe('15 %');
    expect(formatPercentBp(10000, 'en')).toBe('100 %');
  });
  it('renders up to two decimals with the locale separator', () => {
    expect(formatPercentBp(1250, 'sr')).toBe('12,5 %');
    expect(formatPercentBp(1250, 'en')).toBe('12.5 %');
    expect(formatPercentBp(1250, 'ru')).toBe('12,5 %');
    expect(formatPercentBp(1, 'sr')).toBe('0,01 %');
    expect(formatPercentBp(1234, 'en')).toBe('12.34 %');
  });
});

describe('formatBagFee — one shape, `80 RSD` or `15 %`', () => {
  it('FIXED renders the integer RSD amount', () => {
    expect(formatBagFee({ feeModel: 'FIXED', bagFee: 80, bagFeePercentBp: null }, 'sr')).toBe(
      '80 RSD',
    );
    expect(formatBagFee({ feeModel: 'FIXED', bagFee: 1500, bagFeePercentBp: null }, 'en')).toBe(
      '1,500 RSD',
    );
  });
  it('PERCENT renders the percent', () => {
    expect(formatBagFee({ feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: 1500 }, 'sr')).toBe(
      '15 %',
    );
    expect(formatBagFee({ feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: 1250 }, 'sr')).toBe(
      '12,5 %',
    );
  });
  it('a malformed projection (value missing for its model) renders the em-dash, never NaN', () => {
    expect(formatBagFee({ feeModel: 'FIXED', bagFee: null, bagFeePercentBp: null }, 'sr')).toBe(
      '—',
    );
    expect(formatBagFee({ feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: null }, 'sr')).toBe(
      '—',
    );
  });
});

describe('parsePercentToBp — locale-tolerant input → bp at the edge', () => {
  it('accepts comma and dot decimals, up to 2 places', () => {
    expect(parsePercentToBp('15')).toBe(1500);
    expect(parsePercentToBp('12,5')).toBe(1250);
    expect(parsePercentToBp('12.5')).toBe(1250);
    expect(parsePercentToBp(' 12.34 ')).toBe(1234);
    expect(parsePercentToBp('0,01')).toBe(1);
    expect(parsePercentToBp('100')).toBe(10000);
    expect(parsePercentToBp('100,00')).toBe(10000);
  });
  it('rejects out-of-range, 3+ decimals, empty and junk', () => {
    expect(parsePercentToBp('0')).toBeNull();
    expect(parsePercentToBp('0,00')).toBeNull();
    expect(parsePercentToBp('100,01')).toBeNull();
    expect(parsePercentToBp('12,345')).toBeNull();
    expect(parsePercentToBp('')).toBeNull();
    expect(parsePercentToBp('abc')).toBeNull();
    expect(parsePercentToBp('-5')).toBeNull();
    expect(parsePercentToBp('1e2')).toBeNull();
  });
  it('never drifts through float math (0.29 → 29 bp, 1.15 → 115 bp)', () => {
    expect(parsePercentToBp('0.29')).toBe(29);
    expect(parsePercentToBp('1,15')).toBe(115);
  });
});

describe('bpToPercentInput — prefill for the edit field', () => {
  it('uses the locale decimal separator, no grouping, no trailing zeros', () => {
    expect(bpToPercentInput(1500, 'sr')).toBe('15');
    expect(bpToPercentInput(1250, 'sr')).toBe('12,5');
    expect(bpToPercentInput(1250, 'en')).toBe('12.5');
    expect(bpToPercentInput(10000, 'en')).toBe('100');
  });
});

describe('parsePositiveInt — the one RSD-amount parser for the admin dialogs', () => {
  it('accepts positive integers (trimmed) and rejects everything else', () => {
    expect(parsePositiveInt('80')).toBe(80);
    expect(parsePositiveInt(' 1200 ')).toBe(1200);
    expect(parsePositiveInt('0')).toBeNull();
    expect(parsePositiveInt('')).toBeNull();
    expect(parsePositiveInt('12,5')).toBeNull();
    expect(parsePositiveInt('-5')).toBeNull();
    expect(parsePositiveInt('1e3')).toBeNull();
  });
});
