import { describe, expect, it } from 'vitest';
import { renderIpsQrPng } from './ips-qr-png';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('renderIpsQrPng (local QR image — no NBS network call)', () => {
  it('returns a non-empty PNG buffer', async () => {
    const png = await renderIpsQrPng(
      'K:PR|V:01|C:1|R:160000000000000000|N:Klopino|I:RSD2880,00|SF:221|S:x|RO:0020260017',
    );
    expect(png.length).toBeGreaterThan(0);
    expect(png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
  });

  it('encodes UTF-8 payloads (diacritics) without throwing', async () => {
    const png = await renderIpsQrPng(
      'K:PR|V:01|C:1|R:160000000000000000|N:Klopino DOO Beograd\r\nBulevar oslobođenja 1|I:RSD2880,00|SF:221|S:Plaćanje po fakturi SO-17/2026|RO:0020260017',
    );
    expect(png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
  });
});
