import { FEE_MODELS } from './enums';
import { bagFeeAmount, type BagFeePricing } from './bag-fee';

describe('FEE_MODELS', () => {
  it('is the locked pair, FIXED first (the default)', () => {
    expect(FEE_MODELS).toEqual(['FIXED', 'PERCENT']);
  });
});

describe('bagFeeAmount (the only place the per-bag fee is computed)', () => {
  const fixed: BagFeePricing = { feeModel: 'FIXED', bagFee: 80, bagFeePercentBp: null };
  const percent = (bp: number): BagFeePricing => ({
    feeModel: 'PERCENT',
    bagFee: null,
    bagFeePercentBp: bp,
  });

  it('FIXED returns bagFee regardless of price', () => {
    expect(bagFeeAmount(fixed, 450)).toBe(80);
    expect(bagFeeAmount(fixed, 1000)).toBe(80);
  });

  it('FIXED with a null bagFee is a shape violation, not a silent 0', () => {
    expect(() =>
      bagFeeAmount({ feeModel: 'FIXED', bagFee: null, bagFeePercentBp: null }, 450),
    ).toThrow();
  });

  it('PERCENT 15 % × 450 = 68 (67.5 rounds half up)', () => {
    expect(bagFeeAmount(percent(1500), 450)).toBe(68);
  });
  it('PERCENT 15 % × 449 = 67 (67.35)', () => {
    expect(bagFeeAmount(percent(1500), 449)).toBe(67);
  });
  it('PERCENT 15 % × 200 = 30', () => {
    expect(bagFeeAmount(percent(1500), 200)).toBe(30);
  });
  it('PERCENT 12.5 % × 333 = 42 (41.625)', () => {
    expect(bagFeeAmount(percent(1250), 333)).toBe(42);
  });
  it('PERCENT 100 % × 1000 = 1000', () => {
    expect(bagFeeAmount(percent(10000), 1000)).toBe(1000);
  });
  it('PERCENT 1 bp × 200 = 1 (minimum 1 RSD when the percent is > 0)', () => {
    expect(bagFeeAmount(percent(1), 200)).toBe(1);
  });
  it('PERCENT with a null bp is a shape violation', () => {
    expect(() =>
      bagFeeAmount({ feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: null }, 450),
    ).toThrow();
  });

  it('throws on an unknown model (exhaustive never guard)', () => {
    const bogus = {
      feeModel: 'BOGUS',
      bagFee: null,
      bagFeePercentBp: null,
    } as unknown as BagFeePricing;
    expect(() => bagFeeAmount(bogus, 450)).toThrow(/fee model/i);
  });
});
