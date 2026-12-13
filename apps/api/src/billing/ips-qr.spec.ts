import { describe, expect, it } from 'vitest';
import {
  buildIpsQrString,
  formatIpsAmount,
  formatIpsRo,
  ipsPaymentReference,
  IpsQrError,
} from './ips-qr';

// The account is normalised to exactly 18 digits (strip separators). The demo
// placeholder `160-0000000000000-00` carries 18 digits already.
const ACCOUNT = '160-0000000000000-00';
const ACCOUNT_18 = '160000000000000000';

describe('formatIpsAmount (NBS „I" tag — RSD, comma decimal, two decimals)', () => {
  it('formats whole RSD with a comma and two zero decimals, no grouping', () => {
    expect(formatIpsAmount(2880)).toBe('RSD2880,00');
    expect(formatIpsAmount(1)).toBe('RSD1,00');
    // NO thousands separator even for large totals (NBS forbids grouping here).
    expect(formatIpsAmount(1234567)).toBe('RSD1234567,00');
  });

  it('rejects a non-integer or negative amount (money stays integer)', () => {
    expect(() => formatIpsAmount(28.8)).toThrow(IpsQrError);
    expect(() => formatIpsAmount(-5)).toThrow(IpsQrError);
  });
});

describe('ipsPaymentReference / formatIpsRo (model 00 — {year}{seq:04})', () => {
  it('derives {year}{seq zero-padded to 4} from the invoice number', () => {
    expect(ipsPaymentReference('SO-17/2026')).toBe('20260017');
    expect(ipsPaymentReference('SO-1/2026')).toBe('20260001');
    expect(ipsPaymentReference('SO-1204/2027')).toBe('20271204');
  });

  it('prefixes model 00 for the RO tag (no mod-97)', () => {
    expect(formatIpsRo(ipsPaymentReference('SO-17/2026'))).toBe('0020260017');
  });

  it('throws a typed error on a malformed invoice number', () => {
    expect(() => ipsPaymentReference('17/2026')).toThrow(IpsQrError);
    expect(() => ipsPaymentReference('')).toThrow(IpsQrError);
  });

  it('refuses a sequence that would overflow the 4-digit pad', () => {
    // Five-digit sequences are out of the reconciliation scheme's design.
    expect(() => ipsPaymentReference('SO-12345/2026')).toThrow(IpsQrError);
  });
});

describe('buildIpsQrString (NBS IPS QR — exact wire format)', () => {
  const base = {
    issuer: { account: ACCOUNT },
    recipientName:
      'Klopino DOO Beograd\r\nBulevar oslobođenja 1, 11000 Beograd',
    amountRsd: 2880,
    purpose: 'Plaćanje po fakturi SO-17/2026',
    referenceRo: formatIpsRo(ipsPaymentReference('SO-17/2026')),
  };

  it('assembles the fields in order with the fixed constants', () => {
    const s = buildIpsQrString(base);
    expect(s).toBe(
      'K:PR|V:01|C:1|R:160000000000000000|' +
        'N:Klopino DOO Beograd\r\nBulevar oslobođenja 1, 11000 Beograd|' +
        'I:RSD2880,00|SF:221|S:Plaćanje po fakturi SO-17/2026|RO:0020260017',
    );
  });

  it('normalises the account to exactly 18 digits (R tag)', () => {
    expect(buildIpsQrString(base)).toContain(`R:${ACCOUNT_18}`);
  });

  it('OMITS the payer (P) tag entirely — never an empty |P:|', () => {
    const s = buildIpsQrString(base);
    expect(s).not.toContain('P:');
    // (S: and SF: contain no bare P; the assertion above is exact enough.)
  });

  it('never ends with a trailing pipe', () => {
    expect(buildIpsQrString(base).endsWith('|')).toBe(false);
  });

  it('throws IpsQrError when the account is not exactly 18 digits', () => {
    expect(() =>
      buildIpsQrString({ ...base, issuer: { account: '160-123-00' } }),
    ).toThrow(IpsQrError);
    expect(() =>
      buildIpsQrString({
        ...base,
        issuer: { account: '1600000000000000000' }, // 19 digits
      }),
    ).toThrow(IpsQrError);
  });

  it('rejects a „|" in the issuer name/address (would inject a spurious field)', () => {
    expect(() =>
      buildIpsQrString({ ...base, recipientName: 'Klopino|DOO' }),
    ).toThrow(IpsQrError);
  });

  it('matches the NBS example shape (K/V/C/R/N/I/SF/S/RO, no P)', () => {
    // NBS doc example (P dropped, SF:221, model-00 RO):
    // K:PR|V:01|C:1|R:845000000040484987|N:...|I:RSD3596,13|SF:189|S:...|RO:...
    const s = buildIpsQrString({
      issuer: { account: '845000000040484987' },
      recipientName: 'JP EPS BEOGRAD\r\nBALKANSKA 13',
      amountRsd: 3596,
      purpose: 'Plaćanje po fakturi SO-1/2026',
      referenceRo: formatIpsRo(ipsPaymentReference('SO-1/2026')),
    });
    expect(s).toBe(
      'K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD\r\nBALKANSKA 13|' +
        'I:RSD3596,00|SF:221|S:Plaćanje po fakturi SO-1/2026|RO:0020260001',
    );
  });
});
