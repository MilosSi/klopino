import type { BillingItemResponse } from '@so/contracts';
import { describe, expect, it } from 'vitest';
import {
  aggregateStatement,
  formatPeriod,
  paginate,
  recentPeriods,
  sortInvoices,
  toCsv,
} from './report-logic';

describe('toCsv — Excel-friendly for the sr locale', () => {
  it('joins with semicolons and CRLF, prefixed with a UTF-8 BOM', () => {
    expect(
      toCsv([
        ['Tip', 'Broj', 'Iznos'],
        ['Naknade po kesi', 3, 240],
      ]),
    ).toBe('﻿Tip;Broj;Iznos\r\nNaknade po kesi;3;240');
  });

  it('quotes values containing separators, quotes or newlines', () => {
    expect(toCsv([['a;b', 'say "hi"', 'x\ny']])).toBe('﻿"a;b";"say ""hi""";"x\ny"');
  });
});

function item(type: BillingItemResponse['type'], amount: number, id: string): BillingItemResponse {
  return {
    id,
    venueId: '0192f0c0-0000-7000-8000-0000000000a1',
    reservationId: type === 'MONTHLY_FEE' ? null : `0192f0c0-0000-7000-8000-00000000r${id}`,
    type,
    amount,
    period: '2026-07',
  };
}

describe('aggregateStatement — one line per billing type', () => {
  it('sums amounts and counts items per type, plus the grand total', () => {
    const result = aggregateStatement([
      item('BAG_FEE', 80, '01'),
      item('BAG_FEE', 80, '02'),
      item('BAG_FEE', 80, '03'),
      item('MONTHLY_FEE', 3000, '04'),
      item('DISPUTE_CORRECTION', 80, '05'),
    ]);
    expect(result.total).toBe(3320);
    expect(result.byType.BAG_FEE).toEqual({ count: 3, amount: 240 });
    expect(result.byType.MONTHLY_FEE).toEqual({ count: 1, amount: 3000 });
    expect(result.byType.DISPUTE_CORRECTION).toEqual({ count: 1, amount: 80 });
  });

  it('is all zeros for an empty month', () => {
    const result = aggregateStatement([]);
    expect(result.total).toBe(0);
    expect(result.byType.BAG_FEE).toEqual({ count: 0, amount: 0 });
    expect(result.byType.MONTHLY_FEE).toEqual({ count: 0, amount: 0 });
    expect(result.byType.DISPUTE_CORRECTION).toEqual({ count: 0, amount: 0 });
  });
});

describe('sortInvoices — every meaningful column, nulls last', () => {
  const inv = (period: string, total: number, issuedAt: Date | null, paidAt: Date | null) => ({
    id: period,
    chainId: 'c1',
    period,
    total,
    status: 'ISSUED' as const,
    number: null,
    issuedAt,
    paidAt,
  });
  const a = inv('2026-05', 300, new Date('2026-06-01T00:00:00Z'), null);
  const b = inv('2026-06', 100, new Date('2026-07-02T00:00:00Z'), new Date('2026-07-04T00:00:00Z'));
  const c = inv('2026-07', 200, null, null);

  it('sorts by period both directions', () => {
    expect(sortInvoices([a, b, c], 'period', true).map((r) => r.period)).toEqual([
      '2026-07',
      '2026-06',
      '2026-05',
    ]);
    expect(sortInvoices([a, b, c], 'period', false).map((r) => r.period)).toEqual([
      '2026-05',
      '2026-06',
      '2026-07',
    ]);
  });

  it('sorts by total numerically', () => {
    expect(sortInvoices([a, b, c], 'total', false).map((r) => r.total)).toEqual([100, 200, 300]);
    expect(sortInvoices([a, b, c], 'total', true).map((r) => r.total)).toEqual([300, 200, 100]);
  });

  it('sorts by dates with missing values LAST in both directions', () => {
    expect(sortInvoices([c, a, b], 'issuedAt', false).map((r) => r.period)).toEqual([
      '2026-05',
      '2026-06',
      '2026-07',
    ]);
    expect(sortInvoices([c, a, b], 'issuedAt', true).map((r) => r.period)).toEqual([
      '2026-06',
      '2026-05',
      '2026-07',
    ]);
    expect(sortInvoices([a, b, c], 'paidAt', false).map((r) => r.period)).toEqual([
      '2026-06',
      '2026-05',
      '2026-07',
    ]);
  });
});

describe('paginate', () => {
  const rows = Array.from({ length: 15 }, (_, index) => index + 1);
  it('slices a page and reports the page count', () => {
    expect(paginate(rows, 1, 12)).toEqual({ rows: rows.slice(0, 12), pageCount: 2 });
    expect(paginate(rows, 2, 12)).toEqual({ rows: [13, 14, 15], pageCount: 2 });
  });
  it('clamps an out-of-range page and handles empty input', () => {
    expect(paginate(rows, 9, 12).rows).toEqual([13, 14, 15]);
    expect(paginate([], 1, 12)).toEqual({ rows: [], pageCount: 1 });
  });
});

describe('recentPeriods — newest first, YYYY-MM', () => {
  it('lists the last N months including the current one, crossing the year boundary', () => {
    expect(recentPeriods(new Date('2026-02-15T12:00:00Z'), 4)).toEqual([
      '2026-02',
      '2026-01',
      '2025-12',
      '2025-11',
    ]);
  });
});

describe('formatPeriod — locale month name', () => {
  it('formats YYYY-MM per active locale', () => {
    expect(formatPeriod('2026-07', 'sr')).toBe('jul 2026.');
    expect(formatPeriod('2026-07', 'en')).toBe('July 2026');
    expect(formatPeriod('2026-01', 'ru')).toBe('январь 2026 г.');
  });
});
