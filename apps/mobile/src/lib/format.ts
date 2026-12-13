/**
 * Presentation formatting for the buyer app. Pickup windows are DISPLAYED in
 * Europe/Belgrade wall-clock (the pilot market) — all comparisons stay UTC on
 * the server; this is rendering only, never business logic.
 */

const BELGRADE = 'Europe/Belgrade';

/**
 * App language → Intl locale (CLAUDE.md: sr-RS / en-GB / ru-RU). Serbian is
 * additionally pinned to Latin script (no Cyrillic; Intl's bare "sr"
 * would render Cyrillic month names).
 */
function intlLocale(locale: string): string {
  if (locale === 'sr') return 'sr-Latn-RS';
  if (locale === 'en') return 'en-GB';
  if (locale === 'ru') return 'ru-RU';
  return locale;
}

function timeIn(locale: string, at: Date): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: BELGRADE,
  }).format(at);
}

/** "19:30–20:30" (en dash, no spaces). */
export function formatWindow(startUtc: Date, endUtc: Date, locale: string): string {
  return `${timeIn(locale, startUtc)}–${timeIn(locale, endUtc)}`;
}

/** A single Belgrade wall-clock time ("17:30") — e.g. the visible cancel deadline. */
export function formatTime(at: Date, locale: string): string {
  return timeIn(locale, at);
}

/** "14. jul" / "14 July" — history rows (Belgrade calendar day). */
export function formatDate(at: Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: 'numeric',
    month: 'long',
    timeZone: BELGRADE,
  }).format(at);
}

/** Same Belgrade calendar day — decides the "danas" phrasing in deadline copy. */
export function isSameBelgradeDay(a: Date, b: Date): boolean {
  const dayOf = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE }).format(at);
  return dayOf(a) === dayOf(b);
}

/** Belgrade calendar month key, "2026-07" — history sections group on this. */
export function belgradeMonthKey(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE }).format(at).slice(0, 7);
}

/** Same Belgrade calendar month — decides the "Ovaj mesec" section label. */
export function isSameBelgradeMonth(a: Date, b: Date): boolean {
  return belgradeMonthKey(a) === belgradeMonthKey(b);
}

/**
 * "jun 2026" / "June 2026" — history month sections. Built from parts so sr's
 * trailing year period ("2026.") never leaks into the label.
 */
export function formatMonthYear(at: Date, locale: string): string {
  const parts = new Intl.DateTimeFormat(intlLocale(locale), {
    month: 'long',
    year: 'numeric',
    timeZone: BELGRADE,
  }).formatToParts(at);
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  return `${month} ${year}`;
}

/** Venue star average ("4,6" / "4.6") — always one decimal, per locale. */
export function formatStars(avg: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(avg);
}

/**
 * "HH:MM" (Belgrade wall-clock from the venue template) → a short label:
 * "17h" on the hour, "17:30" otherwise; null on junk — render nothing.
 */
export function publishHourLabel(timeLocal: string): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeLocal);
  if (!match?.[1] || !match[2]) return null;
  const hour = String(Number(match[1]));
  return match[2] === '00' ? `${hour}h` : `${hour}:${match[2]}`;
}

/** The one currency unit shown next to amounts (integer RSD, no decimals). */
export const CURRENCY_UNIT = 'RSD';

/** "1.500" (sr) / "1,500" (en) — a bare amount for layouts that style the unit separately. */
export function formatAmount(amount: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 0 }).format(amount);
}

/** "400 RSD" / "1.500 RSD". */
export function formatPrice(amount: number, locale: string): string {
  return `${formatAmount(amount, locale)} ${CURRENCY_UNIT}`;
}

/** "400 m" under a kilometer (rounded to tens), else "1,2 km" (locale decimal). */
export function formatDistance(meters: number, locale: string): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(km);
  return `${formatted} km`;
}

export type PluralCategory = 'one' | 'few' | 'other';

/**
 * Locale plural bucket for count-copy ("još 3 kese"), collapsed to the three
 * categories every locale file defines (ru "many" folds into other) — so the
 * i18n key-parity gate holds across sr/en/ru.
 */
export function pluralCategory(locale: string, count: number): PluralCategory {
  const category = new Intl.PluralRules(locale).select(count);
  if (category === 'one' || category === 'few') return category;
  return 'other';
}

export interface LatLng {
  readonly lat: number;
  readonly lng: number;
}

/** Great-circle distance in meters (for the "· 400 m" card meta + list sort). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
