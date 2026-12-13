import { parseInvoiceNumberSeq, parseInvoiceNumberYear } from '@so/domain';

/**
 * NBS IPS QR string builder. Assembles the exact wire format the National
 * Bank of Serbia's „Generator/Validator NBS IPS QR" defines so a chain owner can
 * scan the invoice with an m-banking app and have the transfer pre-filled
 * (recipient, amount, reference). Pure module: no I/O, no NBS network call — the
 * string is reproducible from the frozen invoice, exactly like the PDF itself.
 *
 * Format (fields joined by `|`, `KEY:value`, NEVER a trailing `|`):
 *   K:PR|V:01|C:1|R:{18 digits}|N:{name+place}|I:RSD{n},{dd}|SF:{code}|S:{purpose}|RO:{model+ref}
 * The payer tag (P) is OMITTED ENTIRELY — the NBS recommendation for invoices
 * reconciled by reference number (never an empty `|P:|`).
 */

/** Failure the caller degrades on (skip the QR + warn) — never crashes an issue. */
export type IpsQrReason =
  | 'ACCOUNT_NOT_18_DIGITS'
  | 'RECIPIENT_NAME_HAS_DELIMITER'
  | 'INVALID_INVOICE_NUMBER'
  | 'INVALID_AMOUNT';

export class IpsQrError extends Error {
  readonly code: string;
  constructor(readonly reason: IpsQrReason) {
    super(`IPS QR failure: ${reason}`);
    this.name = 'IpsQrError';
    this.code = `IPS_QR_${reason}`;
  }
}

// SF — payment code. 221 = promet robe i usluga (B2B invoice). Fixed
// (O1); a module constant, not a parameter (YAGNI until a second code).
const IPS_PAYMENT_CODE = '221';

// RO — reference model. 00 = plain numeric reference, no ISO 7064 check digit
// (O3). The same reference prints on the human „Poziv na broj" line.
const IPS_REFERENCE_MODEL = '00';

/**
 * The „I" tag: `RSD` + integer amount + `,00`. COMMA decimal separator, exactly
 * two decimals, NO thousands separator (NBS forbids grouping here). Money stays
 * integer minor units — no float math; a fractional model is a future change.
 */
export function formatIpsAmount(rsdInteger: number): string {
  if (!Number.isInteger(rsdInteger) || rsdInteger < 0) {
    throw new IpsQrError('INVALID_AMOUNT');
  }
  return `RSD${rsdInteger},00`;
}

/**
 * The numeric model-00 reference for an invoice: `{year}{seq zero-padded to 4}`
 * derived purely from the frozen document number (`SO-17/2026` → `20260017`).
 * The seq pad is four digits — a fifth digit is out of the scheme's design and
 * throws rather than silently colliding references.
 */
export function ipsPaymentReference(invoiceNumber: string): string {
  const seq = parseInvoiceNumberSeq(invoiceNumber);
  const year = parseInvoiceNumberYear(invoiceNumber);
  if (seq === null || year === null) {
    throw new IpsQrError('INVALID_INVOICE_NUMBER');
  }
  if (seq > 9999) throw new IpsQrError('INVALID_INVOICE_NUMBER');
  return `${year}${String(seq).padStart(4, '0')}`;
}

/** The „RO" tag value: model `00` + the numeric reference. */
export function formatIpsRo(reference: string): string {
  return `${IPS_REFERENCE_MODEL}${reference}`;
}

/** Strip every non-digit from an account and assert exactly 18 digits. */
function normaliseAccount(account: string): string {
  const digits = account.replace(/\D/g, '');
  if (digits.length !== 18) throw new IpsQrError('ACCOUNT_NOT_18_DIGITS');
  return digits;
}

export interface IpsQrInput {
  /** The recipient's account — normalised to 18 digits for the R tag. */
  issuer: { account: string };
  /** Recipient name + place for the N tag (may contain `\r\n`). */
  recipientName: string;
  /** Integer minor units (RSD) — the frozen invoice total. */
  amountRsd: number;
  /** Purpose text for the S tag. */
  purpose: string;
  /** The full RO value (model + reference), e.g. `formatIpsRo(...)`. */
  referenceRo: string;
}

/** Assemble the exact NBS IPS QR string (throws IpsQrError on bad input). */
export function buildIpsQrString(input: IpsQrInput): string {
  const account = normaliseAccount(input.issuer.account);
  // A stray `|` in issuer config would inject a spurious field (the NBS format
  // has no escaping) and corrupt the whole code — reject rather than emit junk.
  if (input.recipientName.includes('|')) {
    throw new IpsQrError('RECIPIENT_NAME_HAS_DELIMITER');
  }
  const fields = [
    'K:PR',
    'V:01',
    'C:1',
    `R:${account}`,
    `N:${input.recipientName}`,
    `I:${formatIpsAmount(input.amountRsd)}`,
    `SF:${IPS_PAYMENT_CODE}`,
    `S:${input.purpose}`,
    `RO:${input.referenceRo}`,
  ];
  return fields.join('|');
}
