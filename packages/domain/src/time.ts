import { TZDate } from '@date-fns/tz';

const BELGRADE = 'Europe/Belgrade';

/**
 * Convert a local Europe/Belgrade date + "HH:MM" wall-clock time to a UTC
 * instant, following DST. Windows are entered locally by venue staff and stored
 * as UTC; all deadline math is then pure UTC arithmetic (see deadlines.ts).
 */
export function belgradeWindowToUtc(dateISO: string, localHHmm: string): Date {
  const [year, month, day] = dateISO.split('-').map(Number);
  const [hours, minutes] = localHHmm.split(':').map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hours === undefined ||
    minutes === undefined ||
    Number.isNaN(year + month + day + hours + minutes)
  ) {
    throw new Error(`Invalid Belgrade window: "${dateISO} ${localHHmm}"`);
  }
  const local = new TZDate(year, month - 1, day, hours, minutes, 0, 0, BELGRADE);
  return new Date(local.getTime());
}

/**
 * The Belgrade-local calendar date (`YYYY-MM-DD`) of a UTC instant, DST-aware.
 * Used by the auto-publish cron to pick "today" in the venue's timezone, since
 * an offer's day is the local day, not the UTC day.
 */
export function belgradeDateISO(instant: Date): string {
  const local = new TZDate(instant, BELGRADE);
  const year = local.getFullYear();
  const month = String(local.getMonth() + 1).padStart(2, '0');
  const day = String(local.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * The Belgrade wall-clock hour (0-23) of a UTC instant, DST-aware. Used by the
 * hourly auto-publish cron to decide which templates' publishTimeLocal has
 * been reached (see publishHourReached in offer.ts). During the fall-back
 * repeated hour this can map two different UTC instants to the same local
 * hour — harmless for an hourly cron gated by "<=", and the (venue,date)
 * unique index prevents any resulting double-publish.
 */
export function belgradeHour(instant: Date): number {
  const local = new TZDate(instant, BELGRADE);
  return local.getHours();
}
