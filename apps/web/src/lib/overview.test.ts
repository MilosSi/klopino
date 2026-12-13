import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { presetRange, rangeDays } from './overview';

/**
 * Pure preset math over the Belgrade calendar date (`todayISO`, which reads
 * `Intl.DateTimeFormat` with `timeZone: 'Europe/Belgrade'` over `new Date()`).
 * Freezing the system clock exercises the month/year rollover edges without
 * touching the DOM.
 */
describe('presetRange', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lastMonth crosses a year boundary: mid-January → December of the previous year', () => {
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
    expect(presetRange('lastMonth')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });

  it('lastMonth resolves February’s actual end (28 days, non-leap 2026)', () => {
    vi.setSystemTime(new Date('2026-03-10T12:00:00Z'));
    expect(presetRange('lastMonth')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('30d is 30 inclusive days ending today', () => {
    vi.setSystemTime(new Date('2026-07-15T12:00:00Z'));
    const range = presetRange('30d');
    expect(range.to).toBe('2026-07-15');
    expect(range.from).toBe('2026-06-16');
    expect(rangeDays(range.from, range.to)).toBe(30);
  });

  it('today collapses from and to onto the same Belgrade calendar date', () => {
    vi.setSystemTime(new Date('2026-07-15T22:30:00Z')); // 00:30 Belgrade the next day (summer, UTC+2)
    const range = presetRange('today');
    expect(range).toEqual({ from: '2026-07-16', to: '2026-07-16' });
  });

  it('month spans the 1st of the current month through today', () => {
    vi.setSystemTime(new Date('2026-07-15T12:00:00Z'));
    expect(presetRange('month')).toEqual({ from: '2026-07-01', to: '2026-07-15' });
  });

  it('7d is 7 inclusive days ending today', () => {
    vi.setSystemTime(new Date('2026-07-15T12:00:00Z'));
    const range = presetRange('7d');
    expect(range).toEqual({ from: '2026-07-09', to: '2026-07-15' });
    expect(rangeDays(range.from, range.to)).toBe(7);
  });
});

describe('rangeDays', () => {
  it('counts inclusive days between two ISO dates', () => {
    expect(rangeDays('2026-07-01', '2026-07-10')).toBe(10);
  });

  it('a single day counts as 1', () => {
    expect(rangeDays('2026-07-01', '2026-07-01')).toBe(1);
  });
});
