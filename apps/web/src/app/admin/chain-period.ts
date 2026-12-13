import { localeTag } from '../../lib/format';

/** `2026-03` → the local Date of that period's first day. */
export function periodStart(period: string): Date {
  return new Date(`${period}-01T00:00:00`);
}

/** `2026-07` → „jul 2026." per active locale (the invoice month label). */
export function periodLabel(period: string, language: string): string {
  const parsed = periodStart(period);
  if (Number.isNaN(parsed.getTime())) return period;
  return new Intl.DateTimeFormat(localeTag(language), {
    month: 'long',
    year: 'numeric',
  }).format(parsed);
}
