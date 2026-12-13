import { metersBetween } from './geo';

describe('metersBetween (haversine)', () => {
  it('is 0 for the same point', () => {
    expect(metersBetween({ lat: 44.8, lng: 20.4 }, { lat: 44.8, lng: 20.4 })).toBe(0);
  });

  it('approximates a known short distance (0.001° lat ≈ 111 m)', () => {
    const d = metersBetween({ lat: 44.8, lng: 20.4 }, { lat: 44.801, lng: 20.4 });
    expect(d).toBeGreaterThan(105);
    expect(d).toBeLessThan(115);
  });

  it('is symmetric', () => {
    const a = { lat: 44.8, lng: 20.4 };
    const b = { lat: 44.81, lng: 20.46 };
    expect(metersBetween(a, b)).toBeCloseTo(metersBetween(b, a), 6);
  });
});
