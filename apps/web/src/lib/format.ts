/**
 * Locale-aware formatting (CLAUDE.md §2): dates/numbers per active locale
 * (sr-RS / en-GB / ru-RU); currency is always integer RSD, no decimals.
 */

// UI Serbian is Latin script, so the Intl tag pins sr-Latn (plain `sr-RS`
// renders Cyrillic month/weekday names under ICU).
const LOCALE_TAGS: Record<string, string> = {
  sr: 'sr-Latn-RS',
  en: 'en-GB',
  ru: 'ru-RU',
};

export function localeTag(language: string): string {
  return LOCALE_TAGS[language] ?? 'sr-Latn-RS';
}

/** The shared "no data" placeholder for numbers/percents (never a raw `null` or `0`). */
export const EM_DASH = '—';

/**
 * `70%` / `26,8%` — trimmed: drops the decimal when the value is a whole
 * percent. Reads better as a KPI headline number. `null` → em-dash.
 */
export function formatPercent(value: number | null, language: string): string {
  if (value === null) return EM_DASH;
  return new Intl.NumberFormat(localeTag(language), {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value);
}

/**
 * `70,0%` / `26,8%` — ALWAYS one decimal, unlike `formatPercent`. Table
 * columns need every row's percent at the same width so the decimal point
 * lines up; a mix of `70%` and `26,8%` in one column reads as misaligned. Do
 * not collapse this into `formatPercent` — the two styles serve different UI
 * shapes (table column vs. headline number) on purpose. `null` → em-dash.
 */
export function formatPercentFixed(value: number | null, language: string): string {
  if (value === null) return EM_DASH;
  return new Intl.NumberFormat(localeTag(language), {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

/** `1.500` (sr) / `1,500` (en) — a grouped integer (counts, RSD amounts). */
export function formatNumber(value: number, language: string): string {
  return new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: 0 }).format(value);
}

/** The one currency unit shown next to amounts (integer RSD, no decimals). */
export const CURRENCY_UNIT = 'RSD';

/** `400 RSD` / `1,500 RSD` — RSD amounts are integers everywhere. */
export function formatPrice(amount: number, language: string): string {
  return `${formatNumber(amount, language)} ${CURRENCY_UNIT}`;
}

/** `19:30` — device-local wall clock (venue staff are on-site). */
export function formatTime(date: Date, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * `19:30 – 20:30` — a pickup window (modeled on the mobile helper; the admin
 * design spaces the en-dash).
 */
export function formatWindow(startUtc: Date, endUtc: Date, language: string): string {
  return `${formatTime(startUtc, language)} – ${formatTime(endUtc, language)}`;
}

/** `7. jul 2026.` — a plain calendar date (report columns, list rows). */
export function formatDate(date: Date, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), { dateStyle: 'medium' }).format(date);
}

/**
 * Date → the `<input type="date">` value (`YYYY-MM-DD`) from LOCAL date parts.
 * NEVER `toISOString().slice(0, 10)`: the trial dialogs save LOCAL midnight
 * and display via locale formatters, so the UTC day is one behind everywhere
 * east of Greenwich — an ISO-based prefill would silently move the date back
 * a day on every open+save cycle.
 */
export function toDateInputValue(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear())}-${month}-${day}`;
}

/** `7. jul 2026. 10:00` — a date with wall-clock time (e.g. „Kreirano"). */
export function formatDateTime(date: Date, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/** `petak, 3. jul` — the dashboard's day heading. */
export function formatDayHeading(date: Date, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}
