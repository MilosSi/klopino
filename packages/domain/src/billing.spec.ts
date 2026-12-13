import { describe, expect, it } from 'vitest';
import {
  billingPeriodOf,
  formatInvoiceNumber,
  invoiceDueAt,
  invoiceNumberYearOf,
  isPeriodBefore,
  nextBillingPeriod,
  parseInvoiceNumberSeq,
  previousBillingPeriod,
  parseInvoiceNumberYear,
} from './billing';

describe('billingPeriodOf', () => {
  it('returns the YYYY-MM of an instant', () => {
    expect(billingPeriodOf(new Date('2026-03-15T10:00:00Z'))).toBe('2026-03');
  });

  it('zero-pads single-digit months', () => {
    expect(billingPeriodOf(new Date('2026-01-05T12:00:00Z'))).toBe('2026-01');
  });

  // Invoices are Serbian accounting documents: the month is the Belgrade
  // calendar month, not the UTC one.
  it('uses the Belgrade calendar month at the boundary (CET, UTC+1)', () => {
    // 23:30Z on Jan 31 is already 00:30 on Feb 1 in Belgrade.
    expect(billingPeriodOf(new Date('2026-01-31T23:30:00Z'))).toBe('2026-02');
    // 22:59Z on Jan 31 is still 23:59 on Jan 31 in Belgrade.
    expect(billingPeriodOf(new Date('2026-01-31T22:59:59Z'))).toBe('2026-01');
  });

  it('uses the Belgrade calendar month in summer time (CEST, UTC+2)', () => {
    expect(billingPeriodOf(new Date('2026-07-31T22:00:00Z'))).toBe('2026-08');
    expect(billingPeriodOf(new Date('2026-07-31T21:59:59Z'))).toBe('2026-07');
  });

  it('rolls the year over at Belgrade midnight on New Year', () => {
    expect(billingPeriodOf(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01');
    expect(billingPeriodOf(new Date('2026-12-31T22:59:59Z'))).toBe('2026-12');
  });

  it('is unaffected by the DST switch inside a month', () => {
    // 2026-03-29 02:00 → 03:00 local; both sides are still March.
    expect(billingPeriodOf(new Date('2026-03-29T00:59:59Z'))).toBe('2026-03');
    expect(billingPeriodOf(new Date('2026-03-29T01:00:00Z'))).toBe('2026-03');
    // 2026-10-25 03:00 → 02:00 local; still October.
    expect(billingPeriodOf(new Date('2026-10-25T00:30:00Z'))).toBe('2026-10');
    expect(billingPeriodOf(new Date('2026-10-25T01:30:00Z'))).toBe('2026-10');
  });
});

describe('nextBillingPeriod — where a pricing change lands', () => {
  it('returns the following month within a year', () => {
    expect(nextBillingPeriod(new Date('2026-03-15T10:00:00Z'))).toBe('2026-04');
  });

  it('rolls December over into January of the next year', () => {
    expect(nextBillingPeriod(new Date('2026-12-15T12:00:00Z'))).toBe('2027-01');
  });

  it('is leap-agnostic: any February instant maps to March', () => {
    expect(nextBillingPeriod(new Date('2028-02-29T12:00:00Z'))).toBe('2028-03');
    expect(nextBillingPeriod(new Date('2027-02-28T12:00:00Z'))).toBe('2027-03');
  });

  it('follows the Belgrade month at the boundary', () => {
    // 23:30Z on Dec 31 is already January in Belgrade → next is February.
    expect(nextBillingPeriod(new Date('2026-12-31T23:30:00Z'))).toBe('2027-02');
    expect(nextBillingPeriod(new Date('2026-01-31T22:30:00Z'))).toBe('2026-02');
  });
});

describe('previousBillingPeriod — what the monthly invoice run closes', () => {
  // The cron fires at 00:00 Europe/Belgrade on the 1st, which is still the
  // previous day in UTC. It must close the month that just ended.
  it('at Belgrade midnight on the 1st returns the month that just ended (CET)', () => {
    expect(previousBillingPeriod(new Date('2026-12-31T23:00:00Z'))).toBe('2026-12');
    expect(previousBillingPeriod(new Date('2027-01-31T23:00:00Z'))).toBe('2027-01');
  });

  it('at Belgrade midnight on the 1st returns the month that just ended (CEST)', () => {
    expect(previousBillingPeriod(new Date('2026-07-31T22:00:00Z'))).toBe('2026-07');
  });

  it('rolls January back into December of the previous year', () => {
    expect(previousBillingPeriod(new Date('2027-01-15T12:00:00Z'))).toBe('2026-12');
  });

  it('handles the months on either side of the DST switches', () => {
    // 00:00 Belgrade on Apr 1 (CEST) = 22:00Z Mar 31.
    expect(previousBillingPeriod(new Date('2026-03-31T22:00:00Z'))).toBe('2026-03');
    // 00:00 Belgrade on Nov 1 (CET) = 23:00Z Oct 31.
    expect(previousBillingPeriod(new Date('2026-10-31T23:00:00Z'))).toBe('2026-10');
  });
});

describe('isPeriodBefore', () => {
  it('compares periods chronologically', () => {
    expect(isPeriodBefore('2026-11', '2026-12')).toBe(true);
    expect(isPeriodBefore('2026-12', '2027-01')).toBe(true);
    expect(isPeriodBefore('2026-12', '2026-12')).toBe(false);
    expect(isPeriodBefore('2027-01', '2026-12')).toBe(false);
  });
});

describe('invoiceDueAt (payment due date = issuedAt + 15 days)', () => {
  it('is null until the invoice is issued', () => {
    expect(invoiceDueAt(null)).toBeNull();
  });

  it('adds exactly 15 days to issuedAt', () => {
    expect(invoiceDueAt(new Date('2026-07-01T00:00:00Z'))).toEqual(
      new Date('2026-07-16T00:00:00Z'),
    );
  });

  it('rolls over the month boundary', () => {
    expect(invoiceDueAt(new Date('2026-07-20T09:30:00Z'))).toEqual(
      new Date('2026-08-04T09:30:00Z'),
    );
  });

  it('rolls December over into the next year', () => {
    expect(invoiceDueAt(new Date('2026-12-25T12:00:00Z'))).toEqual(
      new Date('2027-01-09T12:00:00Z'),
    );
  });

  it('handles the leap-February span', () => {
    expect(invoiceDueAt(new Date('2028-02-20T00:00:00Z'))).toEqual(
      new Date('2028-03-06T00:00:00Z'),
    );
  });
});

describe('invoice number (SO-{sequence}/{year}, assigned at issue time)', () => {
  it('formats the number as SO-{seq}/{year} without padding', () => {
    expect(formatInvoiceNumber(1, 2026)).toBe('SO-1/2026');
    expect(formatInvoiceNumber(17, 2026)).toBe('SO-17/2026');
    expect(formatInvoiceNumber(1204, 2027)).toBe('SO-1204/2027');
  });

  it('rejects a non-positive or non-integer sequence', () => {
    expect(() => formatInvoiceNumber(0, 2026)).toThrow();
    expect(() => formatInvoiceNumber(-3, 2026)).toThrow();
    expect(() => formatInvoiceNumber(1.5, 2026)).toThrow();
  });

  it('numbers by the Belgrade calendar year of issuance', () => {
    expect(invoiceNumberYearOf(new Date('2026-07-01T10:00:00Z'))).toBe(2026);
    // 23:30 UTC on New Year's Eve is already 00:30 on Jan 1 in Belgrade
    // (CET, UTC+1 in winter) — the legal document belongs to the new year.
    expect(invoiceNumberYearOf(new Date('2026-12-31T23:30:00Z'))).toBe(2027);
    // Under DST (CEST, UTC+2) 22:30 UTC on Jun 30 is 00:30 Jul 1 locally —
    // same year either way, but the offset math must not drift a day.
    expect(invoiceNumberYearOf(new Date('2026-06-30T22:30:00Z'))).toBe(2026);
    expect(invoiceNumberYearOf(new Date('2026-01-01T00:30:00Z'))).toBe(2026);
  });

  it('parses the sequence back out of a number (round-trip)', () => {
    expect(parseInvoiceNumberSeq('SO-17/2026')).toBe(17);
    expect(parseInvoiceNumberSeq(formatInvoiceNumber(9, 2027))).toBe(9);
  });

  it('returns null for a malformed number', () => {
    expect(parseInvoiceNumberSeq('17/2026')).toBeNull();
    expect(parseInvoiceNumberSeq('SO-x/2026')).toBeNull();
    expect(parseInvoiceNumberSeq('')).toBeNull();
  });

  it('parses the year out of a number', () => {
    expect(parseInvoiceNumberYear('SO-17/2026')).toBe(2026);
    expect(parseInvoiceNumberYear('SO-1204/2027')).toBe(2027);
  });

  it('returns null for a malformed number when parsing the year', () => {
    expect(parseInvoiceNumberYear('17/2026')).toBeNull();
    expect(parseInvoiceNumberYear('SO-1/26')).toBeNull();
    expect(parseInvoiceNumberYear('')).toBeNull();
  });
});
