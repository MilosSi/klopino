import type { AdminStatementLine } from '@so/contracts';
// Default import on purpose: pdfmake's server entry exports a stateful
// INSTANCE — destructuring `setFonts`/`createPdf` detaches `this` and breaks.
import pdfmake from 'pdfmake';
import type { Content, TableCell } from 'pdfmake';
import type { Column, TDocumentDefinitions } from 'pdfmake/interfaces';
import { buildIpsQrString, formatIpsRo, ipsPaymentReference } from './ips-qr';
import { renderIpsQrDataUrl } from './ips-qr-png';

/**
 * The invoice PDF — a real accounting document rendered from the FROZEN
 * statement projection (one source, no new math). Pure module: no Nest, no I/O
 * besides font files resolved out of installed packages.
 *
 * Copy note: the document is deliberately single-locale Serbian (sr-Latn) —
 * a Serbian accounting document has one legal wording, unlike UI copy which
 * ships in three locales. The strings live in INVOICE_PDF_COPY below and the
 * unit test proves the diacritics survive into the extracted PDF text.
 */

export interface InvoiceIssuer {
  name: string;
  address: string;
  /** Matični broj. */
  registrationNumber: string;
  pib: string;
  bank: string;
  /** Broj računa for incoming payments. */
  account: string;
}

export interface InvoicePdfData {
  /** Legal document number `SO-{redni}/{godina}`. */
  number: string;
  /** OVERDUE is still an issued document — callers map it to ISSUED. */
  status: 'ISSUED' | 'PAID';
  /** Billing period `YYYY-MM`. */
  period: string;
  issuedAt: Date;
  dueAt: Date;
  chain: { name: string; pib: string; registrationNumber: string };
  issuer: InvoiceIssuer;
  /** NONE = outside the VAT system (član 33 clause, no VAT columns). */
  vatMode: 'NONE';
  lines: AdminStatementLine[];
  /** Integer minor units (RSD) — the stored, frozen invoice total. */
  total: number;
}

// --- Klopino design tokens (README "Design Tokens" — same as email/panel) ----
const TERRACOTTA = '#C45A2A';
const INK = '#22190F';
const CREAM = '#FBF7F0';
const BORDER = '#E6DAC8';
const MUTED = '#8D7F6C';
const BODY = '#5F5346';
const DANGER = '#A03B2A';

/** sr-Latn copy of the accounting document (see module note). */
const COPY = {
  documentTitle: 'RAČUN',
  statusIssued: 'IZDATA',
  statusPaid: 'PLAĆENA',
  issueDate: 'Datum izdavanja',
  supplyDate: 'Datum prometa',
  dueDate: 'Datum valute',
  paymentTerm: 'Valuta plaćanja: 15 dana',
  billingPeriod: 'Period fakturisanja',
  issuerTitle: 'Izdavalac',
  buyerTitle: 'Kupac',
  regNumberLabel: 'Matični broj',
  pibLabel: 'PIB',
  bankLabel: 'Banka',
  accountLabel: 'Broj računa',
  colItem: 'Stavka',
  colQty: 'Količina',
  colUnit: 'Cena',
  colAmount: 'Iznos',
  lineBags: (venue: string): string => `Kese · ${venue}`,
  lineMonthly: (count: number): string =>
    `Mesečna osnova · ${count} ${count === 1 ? 'lokal' : 'lokala'}`,
  lineCorrectionDispute: (code: string): string =>
    `Korekcija · spor ${code} rešen u korist lokala`,
  lineCorrectionReservation: (code: string): string =>
    `Korekcija · rezervacija RZ-${code}`,
  lineCorrectionOther: 'Korekcija',
  grandTotal: 'UKUPNO ZA UPLATU',
  legalNote:
    'Faktura je izdata u elektronskom obliku i punovažna je bez pečata i potpisa.',
  vatClauseNone:
    'Obveznik nije u sistemu PDV-a. PDV nije obračunat u skladu sa članom 33. Zakona o porezu na dodatu vrednost.',
  paymentTitle: 'Instrukcije za plaćanje',
  paymentAccountLabel: 'Račun primaoca',
  paymentReferenceLabel: 'Poziv na broj',
  paymentAmountLabel: 'Iznos za uplatu',
  // NBS-mandated label printed next to the IPS QR code.
  paymentQrCaption: 'NBS IPS QR',
  paymentPurpose: (number: string): string => `Plaćanje po fakturi ${number}`,
} as const;

// --- fonts: TTFs shipped by npm packages (no hand-downloaded binaries) -------
let fontsRegistered = false;

function registerFonts(): void {
  if (fontsRegistered) return;
  const ttf = (specifier: string): string => require.resolve(specifier);
  pdfmake.setFonts({
    Bitter: {
      normal: ttf('@expo-google-fonts/bitter/400Regular/Bitter_400Regular.ttf'),
      bold: ttf('@expo-google-fonts/bitter/700Bold/Bitter_700Bold.ttf'),
    },
    Commissioner: {
      normal: ttf(
        '@expo-google-fonts/commissioner/400Regular/Commissioner_400Regular.ttf',
      ),
      bold: ttf(
        '@expo-google-fonts/commissioner/700Bold/Commissioner_700Bold.ttf',
      ),
    },
    JetBrainsMono: {
      normal: ttf(
        '@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf',
      ),
      bold: ttf(
        '@expo-google-fonts/jetbrains-mono/700Bold/JetBrainsMono_700Bold.ttf',
      ),
    },
  });
  fontsRegistered = true;
}

// --- pure formatting helpers -------------------------------------------------

/** Basis points as a percent with at most 2 decimals, sr-RS: 1500 → „15 %", 1250 → „12,5 %". */
const percent = (bp: number): string =>
  `${new Intl.NumberFormat('sr-RS', { maximumFractionDigits: 2 }).format(bp / 100)} %`;

/** Integer RSD with sr-RS grouping: 2880 → „2.880 RSD". */
const rsd = (amount: number): string =>
  `${new Intl.NumberFormat('sr-RS').format(amount)} RSD`;

/** `dd.MM.yyyy.` in Europe/Belgrade — deterministic, locale-data-proof. */
function belgradeDate(instant: Date): string {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Belgrade',
  }).format(instant);
  return `${formatted.replaceAll('/', '.')}.`;
}

function periodParts(period: string): { year: number; month: number } {
  const [yearRaw = '', monthRaw = ''] = period.split('-');
  return { year: Number(yearRaw), month: Number(monthRaw) };
}

/** The last calendar day of a `YYYY-MM` period as a UTC instant. */
function periodLastDayDate(period: string): Date {
  const { year, month } = periodParts(period);
  return new Date(Date.UTC(year, month, 0));
}

/** `2026-06` → „jun 2026." (sr-Latn month name). */
function periodDisplay(period: string): string {
  const { year, month } = periodParts(period);
  return new Intl.DateTimeFormat('sr-Latn-RS', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Statement-line label — mirrors the admin desk wording exactly. */
function lineLabel(line: AdminStatementLine): string {
  switch (line.kind) {
    case 'BAGS':
      return COPY.lineBags(line.venueName);
    case 'MONTHLY':
      return COPY.lineMonthly(line.venueCount);
    case 'CORRECTION':
      if (line.disputeCode !== null) {
        return COPY.lineCorrectionDispute(line.disputeCode);
      }
      if (line.reservationCode !== null) {
        return COPY.lineCorrectionReservation(line.reservationCode);
      }
      return COPY.lineCorrectionOther;
    default:
      return line satisfies never;
  }
}

const MONO = { font: 'JetBrainsMono' } as const;

/** One key→value row for the meta/payment blocks. */
const kv = (label: string, value: string, mono = false): TableCell[] => [
  { text: label, color: MUTED, fontSize: 8.5 },
  { text: value, color: INK, fontSize: 9.5, ...(mono ? MONO : { bold: true }) },
];

/**
 * The „Cena" column: a PERCENT bags line shows the percent itself
 * („15 %") — its per-bag amount varies with each offer price, so a unit
 * amount would be a lie and „—" would look like an error.
 */
function unitCell(line: AdminStatementLine): string {
  if (line.kind === 'BAGS' && line.feeModel === 'PERCENT') {
    return line.percentBp === null ? '—' : percent(line.percentBp);
  }
  if (line.kind === 'CORRECTION' || line.unitFee === null) return '—';
  return rsd(line.unitFee);
}

function itemRow(line: AdminStatementLine): TableCell[] {
  const correction = line.kind === 'CORRECTION';
  const amountColor = correction ? DANGER : INK;
  const qty =
    line.kind === 'BAGS'
      ? String(line.count)
      : line.kind === 'MONTHLY'
        ? String(line.venueCount)
        : '—';
  const unit = unitCell(line);
  return [
    { text: lineLabel(line), color: correction ? DANGER : BODY, fontSize: 9.5 },
    { text: qty, alignment: 'right', color: BODY, fontSize: 9.5, ...MONO },
    { text: unit, alignment: 'right', color: MUTED, fontSize: 9.5, ...MONO },
    {
      text: rsd(line.amount),
      alignment: 'right',
      color: amountColor,
      bold: true,
      fontSize: 9.5,
      ...MONO,
    },
  ];
}

/** The VAT clause for the configured mode — exhaustive over the enum. */
function vatClause(mode: InvoicePdfData['vatMode']): string {
  switch (mode) {
    case 'NONE':
      return COPY.vatClauseNone;
    default:
      return mode satisfies never;
  }
}

/**
 * The NBS IPS QR block for the payment instructions. `referenceLine` is
 * the human „Poziv na broj" value (numeric model-00 reference, matching the QR);
 * `qrDataUrl` is the rendered PNG data URL, absent when it could not be built.
 */
export interface InvoiceIpsQr {
  referenceLine: string;
  qrDataUrl?: string;
}

/** Declarative document definition — exported for structural tests if needed. */
export function buildInvoiceDocDefinition(
  data: InvoicePdfData,
  ips?: InvoiceIpsQr,
): TDocumentDefinitions {
  const statusLabel =
    data.status === 'PAID' ? COPY.statusPaid : COPY.statusIssued;
  const { year, month } = periodParts(data.period);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const header: Content = {
    columns: [
      {
        width: '*',
        stack: [
          {
            text: 'Klopino',
            font: 'Bitter',
            bold: true,
            fontSize: 20,
            color: TERRACOTTA,
          },
          {
            text: data.issuer.name,
            color: INK,
            bold: true,
            fontSize: 9.5,
            margin: [0, 6, 0, 0],
          },
          { text: data.issuer.address, color: BODY, fontSize: 8.5 },
          {
            text: `${COPY.regNumberLabel} ${data.issuer.registrationNumber} · ${COPY.pibLabel} ${data.issuer.pib}`,
            color: MUTED,
            fontSize: 8.5,
            ...MONO,
          },
          {
            text: `${data.issuer.bank} · ${data.issuer.account}`,
            color: MUTED,
            fontSize: 8.5,
            ...MONO,
          },
        ],
      },
      {
        width: 'auto',
        stack: [
          {
            text: `${COPY.documentTitle} ${data.number}`,
            font: 'Bitter',
            bold: true,
            fontSize: 15,
            color: INK,
            alignment: 'right',
          },
          {
            text: statusLabel,
            alignment: 'right',
            color: data.status === 'PAID' ? '#3E7A47' : TERRACOTTA,
            bold: true,
            fontSize: 9,
            ...MONO,
            margin: [0, 4, 0, 0],
          },
        ],
      },
    ],
  };

  const meta: Content = {
    margin: [0, 18, 0, 0],
    table: {
      widths: ['auto', '*', 'auto', '*'],
      body: [
        [
          ...kv(COPY.issueDate, belgradeDate(data.issuedAt), true),
          ...kv(
            COPY.supplyDate,
            belgradeDate(periodLastDayDate(data.period)),
            true,
          ),
        ],
        [
          ...kv(COPY.dueDate, belgradeDate(data.dueAt), true),
          ...kv(
            COPY.billingPeriod,
            `1.–${lastDay}. ${periodDisplay(data.period)}`,
          ),
        ],
        [
          { text: '', border: [false, false, false, false] },
          {
            text: COPY.paymentTerm,
            color: MUTED,
            fontSize: 8.5,
            colSpan: 3,
          },
          {},
          {},
        ],
      ],
    },
    layout: 'noBorders',
  };

  const parties: Content = {
    margin: [0, 16, 0, 0],
    columns: [
      {
        width: '*',
        stack: [
          {
            text: COPY.issuerTitle.toUpperCase(),
            color: MUTED,
            fontSize: 8,
            ...MONO,
          },
          {
            text: data.issuer.name,
            color: INK,
            bold: true,
            fontSize: 10.5,
            margin: [0, 3, 0, 0],
          },
          { text: data.issuer.address, color: BODY, fontSize: 9 },
          {
            text: `${COPY.pibLabel} ${data.issuer.pib} · ${COPY.regNumberLabel.toLowerCase()} ${data.issuer.registrationNumber}`,
            color: MUTED,
            fontSize: 8.5,
            ...MONO,
          },
        ],
      },
      {
        width: '*',
        stack: [
          {
            text: COPY.buyerTitle.toUpperCase(),
            color: MUTED,
            fontSize: 8,
            ...MONO,
          },
          {
            text: data.chain.name,
            color: INK,
            bold: true,
            fontSize: 10.5,
            margin: [0, 3, 0, 0],
          },
          {
            text: `${COPY.pibLabel} ${data.chain.pib} · ${COPY.regNumberLabel.toLowerCase()} ${data.chain.registrationNumber}`,
            color: MUTED,
            fontSize: 8.5,
            ...MONO,
          },
        ],
      },
    ],
    columnGap: 24,
  };

  const headerCell = (text: string, alignment?: 'right'): TableCell => ({
    text,
    color: MUTED,
    fontSize: 8,
    bold: true,
    ...MONO,
    fillColor: CREAM,
    ...(alignment === undefined ? {} : { alignment }),
  });

  const items: Content = {
    margin: [0, 18, 0, 0],
    table: {
      headerRows: 1,
      widths: ['*', 'auto', 'auto', 'auto'],
      body: [
        [
          headerCell(COPY.colItem.toUpperCase()),
          headerCell(COPY.colQty.toUpperCase(), 'right'),
          headerCell(COPY.colUnit.toUpperCase(), 'right'),
          headerCell(COPY.colAmount.toUpperCase(), 'right'),
        ],
        ...data.lines.map(itemRow),
        [
          {
            text: COPY.grandTotal,
            color: INK,
            bold: true,
            fontSize: 10,
            ...MONO,
          },
          { text: '' },
          { text: '' },
          {
            text: rsd(data.total),
            alignment: 'right',
            color: TERRACOTTA,
            bold: true,
            fontSize: 13,
            font: 'Bitter',
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: () => 0,
      hLineColor: () => BORDER,
      paddingTop: () => 6,
      paddingBottom: () => 6,
      paddingLeft: () => 8,
      paddingRight: () => 8,
    },
  };

  // The „Poziv na broj" shown to a human matches the QR's RO tag. Falls
  // back to the document number when no IPS reference was derivable.
  const referenceLine = ips?.referenceLine ?? data.number;

  const paymentDetails: Column = {
    width: '*',
    stack: [
      {
        text: COPY.paymentTitle.toUpperCase(),
        color: MUTED,
        fontSize: 8,
        ...MONO,
      },
      {
        margin: [0, 6, 0, 0],
        table: {
          widths: ['auto', '*'],
          body: [
            kv(COPY.paymentAccountLabel, data.issuer.account, true),
            kv(COPY.bankLabel, data.issuer.bank),
            kv(COPY.paymentReferenceLabel, referenceLine, true),
            kv(COPY.paymentAmountLabel, rsd(data.total), true),
          ],
        },
        layout: 'noBorders',
      },
    ],
  };

  // The QR column — only when the image was rendered. The „NBS IPS QR" caption
  // is an NBS requirement (the code must be labelled).
  const qrColumn: Column[] =
    ips?.qrDataUrl === undefined
      ? []
      : [
          {
            width: 'auto',
            stack: [
              { image: ips.qrDataUrl, width: 96, alignment: 'center' },
              {
                text: COPY.paymentQrCaption,
                color: MUTED,
                fontSize: 7.5,
                alignment: 'center',
                margin: [0, 4, 0, 0],
                ...MONO,
              },
            ],
          },
        ];

  const payment: Content = {
    margin: [0, 20, 0, 0],
    table: {
      widths: ['*'],
      body: [
        [
          {
            fillColor: CREAM,
            columns: [paymentDetails, ...qrColumn],
            columnGap: 16,
            margin: [12, 10, 12, 10],
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: () => 0.5,
      hLineColor: () => BORDER,
      vLineColor: () => BORDER,
    },
  };

  const legal: Content = {
    margin: [0, 18, 0, 0],
    stack: [
      { text: COPY.legalNote, color: MUTED, fontSize: 8 },
      {
        text: vatClause(data.vatMode),
        color: MUTED,
        fontSize: 8,
        margin: [0, 3, 0, 0],
      },
    ],
  };

  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 46],
    defaultStyle: { font: 'Commissioner', fontSize: 9.5, color: BODY },
    info: {
      title: `${COPY.documentTitle} ${data.number}`,
      author: data.issuer.name,
    },
    content: [header, meta, parties, items, payment, legal],
  };
}

/**
 * Build the NBS IPS QR for an invoice, fully LOCAL — no NBS network call,
 * so the QR is reproducible from the frozen invoice like the rest of the PDF.
 * Degrades on any QR failure (e.g. a misconfigured account): the human „Poziv
 * na broj" still carries the numeric reference when it was derivable, only the
 * scannable image is dropped — the invoice is never blocked.
 */
async function buildIpsQr(data: InvoicePdfData): Promise<InvoiceIpsQr> {
  try {
    const reference = ipsPaymentReference(data.number);
    const referenceLine = `00 ${reference}`;
    const qrString = buildIpsQrString({
      issuer: { account: data.issuer.account },
      recipientName: `${data.issuer.name}\r\n${data.issuer.address}`,
      amountRsd: data.total,
      purpose: COPY.paymentPurpose(data.number),
      referenceRo: formatIpsRo(reference),
    });
    return { referenceLine, qrDataUrl: await renderIpsQrDataUrl(qrString) };
  } catch {
    // Degrade on ANY QR failure (bad account, delimiter, or a qrcode render
    // throw) — the invoice must never be blocked, and the download path must
    // never 500 just because the scannable image couldn't be drawn. The
    // numeric „Poziv na broj" survives when the number parses; the RO is
    // derived purely from it, so slip and QR can never desync.
    try {
      return { referenceLine: `00 ${ipsPaymentReference(data.number)}` };
    } catch {
      return { referenceLine: data.number };
    }
  }
}

/** Render the invoice to a PDF buffer. */
export async function renderInvoicePdf(data: InvoicePdfData): Promise<Buffer> {
  registerFonts();
  const ips = await buildIpsQr(data);
  return pdfmake.createPdf(buildInvoiceDocDefinition(data, ips)).getBuffer();
}
