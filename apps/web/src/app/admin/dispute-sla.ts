import { useEffect, useState } from 'react';

/**
 * SLA math for the dispute decision deadline (windows per the design):
 * past the deadline → `overdue`; less than 8h left → `warning`; else `neutral`.
 * Pure and render-time — the pages re-run it on a 60s tick.
 */
export interface SlaInfo {
  kind: 'overdue' | 'warning' | 'neutral';
  /** Whole minutes past (overdue) or until (warning/neutral) the deadline. */
  minutes: number;
}

const WARNING_WINDOW_MS = 8 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

export function slaInfo(deadline: Date, nowMs: number): SlaInfo {
  const diff = deadline.getTime() - nowMs;
  if (diff < 0) return { kind: 'overdue', minutes: Math.floor(-diff / MINUTE_MS) };
  return {
    kind: diff < WARNING_WINDOW_MS ? 'warning' : 'neutral',
    minutes: Math.floor(diff / MINUTE_MS),
  };
}

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

/** „4 č" / „7 č 40 min" / „45 min" — minutes omitted when 0. */
export function formatSlaDuration(minutes: number, t: TranslateFn): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return t('disputes.durHoursMinutes', { h, m });
  if (h > 0) return t('disputes.durHours', { h });
  return t('disputes.durMinutes', { m });
}

/** Current epoch ms, refreshed on an interval so SLA pills stay honest. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, intervalMs);
    return () => {
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
