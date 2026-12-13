import { describe, expect, it } from 'vitest';
import { fitAvatarSize } from './avatar-scale';

describe('fitAvatarSize', () => {
  it('leaves small images untouched', () => {
    expect(fitAvatarSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitAvatarSize(1024, 1024)).toEqual({ width: 1024, height: 1024 });
  });

  it('scales a phone photo down to a 1024px long side, keeping aspect', () => {
    expect(fitAvatarSize(4032, 3024)).toEqual({ width: 1024, height: 768 });
    expect(fitAvatarSize(3024, 4032)).toEqual({ width: 768, height: 1024 });
  });

  it('never drops the short side below the 200px server minimum', () => {
    // A 4000×250 panorama naively scaled to 1024 wide would be 64px tall.
    const { width, height } = fitAvatarSize(4000, 250);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(200);
    expect(width / height).toBeCloseTo(4000 / 250, 1);
  });

  it('leaves sub-minimum images alone — the server names that failure', () => {
    expect(fitAvatarSize(150, 150)).toEqual({ width: 150, height: 150 });
  });
});
