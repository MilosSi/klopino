import { useEffect, useState } from 'react';
import { enGB, ru, srLatn } from 'react-day-picker/locale';
import 'react-day-picker/style.css';

/**
 * Shared helpers for the token-styled `react-day-picker` popovers
 * (`DatePicker`, `DateRangePicker`). Copied verbatim from the original
 * `venue/overview/period-control.tsx` so both new components share one source;
 * period-control keeps its own copy until a later refactor adopts these.
 */

/** Per-locale calendar labels; UI Serbian is Latin script (srLatn). */
export const DAY_PICKER_LOCALES = { sr: srLatn, en: enGB, ru } as const;

/** `'YYYY-MM-DD'` → local `Date` (midnight, no timezone shift). */
export function toDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** Local `Date` → `'YYYY-MM-DD'` (no UTC round-trip). */
export function toISO(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 2 months side by side needs ~600px — phones get a single month. */
export function useTwoMonths(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 640px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 640px)');
    const onChange = (event: MediaQueryListEvent) => setWide(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return wide;
}
