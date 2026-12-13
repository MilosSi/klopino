import { describe, expect, it } from 'vitest';
import {
  currentPeriod,
  formatPeriod,
  invoicePdfFilename,
  periodLastDay,
  periodLockDate,
  recentPeriods,
} from './invoice-format';

describe('invoice-format — period helpers', () => {
  it('currentPeriod uses UTC month arithmetic', () => {
    expect(currentPeriod(new Date('2026-07-28T10:00:00Z'))).toBe('2026-07');
    expect(currentPeriod(new Date('2026-12-31T23:59:59Z'))).toBe('2026-12');
    expect(currentPeriod(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01');
  });

  it('periodLastDay knows month lengths and leap years', () => {
    expect(periodLastDay('2026-07')).toBe(31);
    expect(periodLastDay('2026-04')).toBe(30);
    expect(periodLastDay('2026-02')).toBe(28);
    expect(periodLastDay('2028-02')).toBe(29);
  });

  it('periodLockDate is the first UTC instant of the FOLLOWING month', () => {
    expect(periodLockDate('2026-07').toISOString()).toBe('2026-08-01T00:00:00.000Z');
    expect(periodLockDate('2026-12').toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('invoicePdfFilename mirrors the API attachment name (slash sanitized)', () => {
    expect(invoicePdfFilename('SO-17/2026')).toBe('Faktura-SO-17-2026.pdf');
    expect(invoicePdfFilename('SO-1/2027')).toBe('Faktura-SO-1-2027.pdf');
  });

  it('re-exports the venue report helpers unchanged', () => {
    expect(recentPeriods(new Date('2026-07-28T00:00:00Z'), 3)).toEqual([
      '2026-07',
      '2026-06',
      '2026-05',
    ]);
    expect(formatPeriod('2026-07', 'sr')).toBe('jul 2026.');
  });
});
