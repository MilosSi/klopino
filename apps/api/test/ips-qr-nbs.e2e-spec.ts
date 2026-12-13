import { describe, expect, it } from 'vitest';
import {
  buildIpsQrString,
  formatIpsRo,
  ipsPaymentReference,
} from '../src/billing/ips-qr';

/**
 * PROOF harness, NOT a runtime dependency. Gated behind RUN_NBS_QR_CHECK
 * so it is SKIPPED in CI — it needs internet and must never gate a release. It
 * POSTs our locally generated IPS strings to the official NBS validator and
 * asserts `s.code === 0` (valid). Production generation stays fully offline; an
 * NBS outage can never block issuing an invoice. One can also paste any of the
 * strings below into https://nbs.rs/QRcode/ by hand.
 */
const NBS_VALIDATE_URL = 'https://nbs.rs/QRcode/api/qr/v1/validate';

// Representative samples — the QR carries only recipient + total + reference,
// so „single vs multi venue" reduces to different whole-RSD totals.
//
// NBS validates the R account against the Serbian bank-account mod-97 rule, so
// this proof uses a real mod-97-valid account (the one from the NBS doc). The
// placeholder INVOICE_ISSUER_ACCOUNT (`160-0000000000000-00`) is NOT a valid
// account and returns code 608 — production must configure a real account for
// the QR to validate. This harness proves the STRING FORMAT is correct.
const issuer = { account: '845000000040484987' };
const recipientName =
  'Klopino DOO Beograd\r\nBulevar oslobođenja 1, 11000 Beograd';
const samples: { label: string; number: string; total: number }[] = [
  { label: 'whole amount, single venue', number: 'SO-17/2026', total: 2880 },
  { label: 'with corrections (net total)', number: 'SO-18/2026', total: 2720 },
  { label: 'multi-venue larger total', number: 'SO-204/2026', total: 154880 },
  { label: 'minimal total', number: 'SO-1/2026', total: 80 },
];

async function nbsValidate(
  qr: string,
): Promise<{ code: number; raw: unknown }> {
  const res = await fetch(NBS_VALIDATE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: qr,
  });
  const json = (await res.json()) as { s?: { code?: number } };
  return { code: json.s?.code ?? -1, raw: json };
}

describe.skipIf(!process.env.RUN_NBS_QR_CHECK)(
  'NBS IPS QR validator (gated proof — needs internet)',
  () => {
    it.each(samples)(
      'validates: $label',
      async ({ number, total }) => {
        const qr = buildIpsQrString({
          issuer,
          recipientName,
          amountRsd: total,
          purpose: `Plaćanje po fakturi ${number}`,
          referenceRo: formatIpsRo(ipsPaymentReference(number)),
        });
        const { code, raw } = await nbsValidate(qr);
        // s.code === 0 → the string passes every NBS rule.
        expect(code, JSON.stringify(raw)).toBe(0);
      },
      30_000,
    );
  },
);
