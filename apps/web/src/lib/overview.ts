import type { OverviewResponse } from '@so/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api-client';

export const OVERVIEW_KEY = ['overview'] as const;

/** Today's Belgrade calendar date (the market's wall clock). */
export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(new Date());
}

function shiftISO(dateISO: string, days: number): string {
  const date = new Date(`${dateISO}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Inclusive day count of a from–to range. */
export function rangeDays(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

export interface DateRange {
  readonly from: string;
  readonly to: string;
}

export const PERIOD_PRESETS = ['today', '7d', '30d', 'month', 'lastMonth'] as const;
export type PresetKey = (typeof PERIOD_PRESETS)[number];

/** A preset only FILLS the from–to fields — there is no separate mode. */
export function presetRange(preset: PresetKey): DateRange {
  const today = todayISO();
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: shiftISO(today, -6), to: today };
    case '30d':
      return { from: shiftISO(today, -29), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
    case 'lastMonth': {
      const firstOfThisMonth = `${today.slice(0, 8)}01`;
      const endOfLastMonth = shiftISO(firstOfThisMonth, -1);
      return { from: `${endOfLastMonth.slice(0, 8)}01`, to: endOfLastMonth };
    }
    default: {
      const exhaustive: never = preset;
      throw new Error(String(exhaustive));
    }
  }
}

/**
 * The manager dashboard read (v2): ONE from–to range; the API compares
 * with the same number of days immediately before it. No Date fields on the
 * wire, so the response is used as-is.
 */
export function useOverview(venueId: string | null, from: string, to: string) {
  return useQuery({
    queryKey: [...OVERVIEW_KEY, venueId ?? 'all', from, to],
    queryFn: () => {
      const venueParam = venueId ? `&venueId=${venueId}` : '';
      return apiFetch<OverviewResponse>(`/overview?from=${from}&to=${to}${venueParam}`);
    },
    refetchInterval: 60_000,
  });
}
