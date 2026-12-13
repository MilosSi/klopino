import { localeTag } from './format';

/**
 * Pure invoice-period helpers shared by the venue Izveštaji page and the admin
 * Fakture pages. Periods are `YYYY-MM` strings; all arithmetic is
 * UTC month math — a period is a calendar month, never a wall-clock range.
 */

/** The last `n` calendar months as YYYY-MM, newest first (UTC month arithmetic). */
export function recentPeriods(now: Date, n: number): string[] {
  const periods: string[] = [];
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth() + 1;
  for (let i = 0; i < n; i += 1) {
    periods.push(`${year}-${String(month).padStart(2, '0')}`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return periods;
}

/** `2026-07` → „jul 2026." / "July 2026" / «июль 2026 г.» per active locale. */
export function formatPeriod(period: string, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${period}-01T00:00:00Z`));
}

/** The `YYYY-MM` period a given instant falls into (UTC). */
export function currentPeriod(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function periodParts(period: string): { year: number; month: number } {
  const [yearRaw = '', monthRaw = ''] = period.split('-');
  return { year: Number(yearRaw), month: Number(monthRaw) };
}

/** The number of the last calendar day of a period (28–31). */
export function periodLastDay(period: string): number {
  const { year, month } = periodParts(period);
  // Day 0 of the NEXT month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The first UTC instant of the FOLLOWING month — the moment the period locks
 * and invoice drafts are generated. Presentation math only: payment terms
 * (`dueAt`) stay server data.
 */
export function periodLockDate(period: string): Date {
  const { year, month } = periodParts(period);
  return new Date(Date.UTC(year, month, 1));
}

/**
 * `SO-17/2026` → `Faktura-SO-17-2026.pdf` — MUST mirror the API's
 * attachment name (slash is not filename-safe); the download endpoints send
 * the same name in Content-Disposition, which CORS keeps unreadable, so the
 * client rebuilds it from the number it already has.
 */
export function invoicePdfFilename(number: string): string {
  return `Faktura-${number.replaceAll('/', '-')}.pdf`;
}
