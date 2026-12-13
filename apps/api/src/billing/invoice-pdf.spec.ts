import { PDFParse } from 'pdf-parse';
import { renderInvoicePdf, type InvoicePdfData } from './invoice-pdf';

/** Extracted text of a rendered PDF (all pages joined). */
async function textOf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

/**
 * Fixture mirrors a real statement projection: bags per venue, one monthly
 * row, corrections with SP-/RZ- references. Names deliberately carry every
 * Serbian diacritic — the extracted text must round-trip them exactly.
 */
const data: InvoicePdfData = {
  number: 'SO-17/2026',
  status: 'ISSUED',
  period: '2026-06',
  issuedAt: new Date('2026-07-01T08:00:00Z'),
  dueAt: new Date('2026-07-16T08:00:00Z'),
  chain: {
    name: 'Poslastičarnica Đurđević',
    pib: '109134321',
    registrationNumber: '21334455',
  },
  issuer: {
    name: 'Klopino DOO Beograd',
    address: 'Bulevar oslobođenja 1, 11000 Beograd',
    registrationNumber: '21999999',
    pib: '112233445',
    bank: 'Demo banka a.d. Beograd',
    account: '160-0000000000000-00',
  },
  vatMode: 'NONE',
  total: 2880,
  lines: [
    {
      kind: 'BAGS',
      venueId: '018f9a1e-0000-7000-8000-000000000011',
      venueName: 'Šećer i žito Čukarica',
      count: 13,
      unitFee: 80,
      amount: 1040,
      feeModel: 'FIXED',
      percentBp: null,
    },
    { kind: 'MONTHLY', venueCount: 2, unitFee: 1000, amount: 2000 },
    {
      kind: 'CORRECTION',
      amount: -80,
      reservationCode: '7C21',
      disputeCode: 'SP-AB3F',
      label: 'DISPUTE',
    },
    {
      kind: 'CORRECTION',
      amount: -80,
      reservationCode: '9D44',
      disputeCode: null,
      label: 'OTHER',
    },
  ],
};

describe('renderInvoicePdf (a real accounting document)', () => {
  let text: string;

  beforeAll(async () => {
    text = await textOf(await renderInvoicePdf(data));
  }, 30_000);

  it('carries the document number and the status badge', () => {
    expect(text).toContain('SO-17/2026');
    expect(text).toContain('IZDATA');
  });

  it('shows the buyer (chain) block with diacritics intact', () => {
    expect(text).toContain('Poslastičarnica Đurđević');
    expect(text).toContain('109134321');
    expect(text).toContain('21334455');
  });

  it('shows the issuer block from config', () => {
    expect(text).toContain('Klopino DOO Beograd');
    expect(text).toContain('Bulevar oslobođenja 1, 11000 Beograd');
    expect(text).toContain('160-0000000000000-00');
    expect(text).toContain('Demo banka a.d. Beograd');
  });

  it('renders every statement line with the admin-desk wording', () => {
    expect(text).toContain('Kese · Šećer i žito Čukarica');
    expect(text).toContain('Mesečna osnova · 2 lokala');
    expect(text).toContain('SP-AB3F');
    expect(text).toContain('RZ-9D44');
  });

  it('renders the dates: izdavanja, prometa (= poslednji dan perioda), valute', () => {
    expect(text).toContain('01.07.2026.');
    expect(text).toContain('30.06.2026.');
    expect(text).toContain('16.07.2026.');
    expect(text).toContain('Valuta plaćanja: 15 dana');
  });

  it('renders the grand total in locale-grouped RSD', () => {
    expect(text).toContain('UKUPNO ZA UPLATU');
    expect(text).toContain('2.880 RSD');
  });

  it('renders payment instructions with the numeric model-00 reference (matches the QR)', () => {
    expect(text).toContain('Poziv na broj');
    // The slip now shows the numeric model-00 reference so it matches the
    // QR's RO tag, while the RAČUN document number stays SO-17/2026 in the header.
    expect(text).toContain('00 20260017');
  });

  it('keeps the SO-{seq}/{year} document number in the header', () => {
    expect(text).toContain('SO-17/2026');
  });

  it('prints the mandatory „NBS IPS QR" label for an ISSUED invoice', () => {
    expect(text).toContain('NBS IPS QR');
  });

  it('prints the „NBS IPS QR" label and reference for a PAID invoice too', async () => {
    const paidText = await textOf(
      await renderInvoicePdf({ ...data, status: 'PAID' }),
    );
    expect(paidText).toContain('NBS IPS QR');
    expect(paidText).toContain('00 20260017');
  });

  it('degrades safely on a bad issuer account: no QR label, but the reference slip survives and the invoice still renders', async () => {
    const badAccount = await textOf(
      await renderInvoicePdf({
        ...data,
        issuer: { ...data.issuer, account: '160-999-00' }, // not 18 digits
      }),
    );
    // The scannable image + its mandatory label are dropped…
    expect(badAccount).not.toContain('NBS IPS QR');
    // …but the numeric „Poziv na broj" (derived from the number, not the
    // account) still prints, and the document is fully intact.
    expect(badAccount).toContain('00 20260017');
    expect(badAccount).toContain('RAČUN SO-17/2026');
    expect(badAccount).toContain('UKUPNO ZA UPLATU');
  });

  it('carries the legal notes: „elektronski dokument" + „član 33" (NON-VAT)', () => {
    expect(text).toContain('bez pečata i potpisa');
    expect(text).toContain('članom 33. Zakona o porezu na dodatu vrednost');
  });

  it('a PERCENT bags line prints the percent in the unit column, not „—"', async () => {
    const percentText = await textOf(
      await renderInvoicePdf({
        ...data,
        lines: [
          {
            kind: 'BAGS',
            venueId: '018f9a1e-0000-7000-8000-000000000011',
            venueName: 'Šećer i žito Čukarica',
            count: 12,
            unitFee: null,
            amount: 812,
            feeModel: 'PERCENT',
            percentBp: 1500,
          },
          {
            kind: 'BAGS',
            venueId: '018f9a1e-0000-7000-8000-000000000012',
            venueName: 'Šećer i žito Vračar',
            count: 3,
            unitFee: null,
            amount: 125,
            feeModel: 'PERCENT',
            percentBp: 1250,
          },
        ],
      }),
    );
    expect(percentText).toContain('15 %');
    expect(percentText).toContain('12,5 %');
    expect(percentText).toContain('812 RSD');
  });

  it('renders PLAĆENA for a paid invoice', async () => {
    const paidText = await textOf(
      await renderInvoicePdf({ ...data, status: 'PAID' }),
    );
    expect(paidText).toContain('PLAĆENA');
  });
});
