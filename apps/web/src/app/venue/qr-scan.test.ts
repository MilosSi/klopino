import { describe, expect, it } from 'vitest';
import { extractPickupCode, supportsQrScan } from './qr-scan';

describe('extractPickupCode (the buyer QR carries exactly the 4-digit code)', () => {
  it('accepts a clean 4-digit payload (with whitespace tolerance)', () => {
    expect(extractPickupCode('4471')).toBe('4471');
    expect(extractPickupCode(' 4471\n')).toBe('4471');
  });
  it('rejects anything else — URLs, short/long digits, letters', () => {
    for (const junk of ['447', '44712', '4a71', 'https://x.test/4471', '']) {
      expect(extractPickupCode(junk)).toBeNull();
    }
  });
});

describe('supportsQrScan (progressive enhancement gate)', () => {
  it('is false in a jsdom environment without BarcodeDetector — the button simply does not render', () => {
    expect(supportsQrScan()).toBe(false);
  });
});
