/** How stale each cron's last SUCCESS may be before /health/deep goes red.
 * 2× the schedule + slack, so one missed tick warns nobody but two do. */
export const CRON_MAX_AGE_MINUTES = {
  'auto-publish': 130, // hourly
  'auto-close': 25, // 10 min — THE money cron, tightest window
  'monthly-invoice': 50_400, // 35 days
  'push-window-reminder': 15,
  'push-rate-reminder': 25,
  'push-ban-lifted': 25,
} as const;
export type CronName = keyof typeof CRON_MAX_AGE_MINUTES;

export type CronHealth = {
  readonly name: CronName;
  readonly status: 'ok' | 'stale' | 'never';
  /** 'never' is healthy only while the system is younger than the cron's own window. */
  readonly healthy: boolean;
  readonly lastSuccessAt: Date | null;
};

/**
 * A cron with no successful run ever ('never') is reported as such, but counts
 * as UNHEALTHY only once the system is older than that cron's own window — a
 * fresh boot must not page; a cron that has never fired on a mature system
 * must. `systemSince` = the oldest heartbeat row of ANY cron (proxy for deploy
 * age), null on a virgin database.
 */
export function evaluateCronHealth(
  lastSuccessByName: ReadonlyMap<string, Date>,
  now: Date,
  systemSince: Date | null,
): { healthy: boolean; crons: CronHealth[] } {
  const crons = (Object.keys(CRON_MAX_AGE_MINUTES) as CronName[]).map((name): CronHealth => {
    const maxAgeMs = CRON_MAX_AGE_MINUTES[name] * 60_000;
    const last = lastSuccessByName.get(name) ?? null;
    if (last !== null) {
      const ok = now.getTime() - last.getTime() <= maxAgeMs;
      return {
        name,
        status: ok ? 'ok' : 'stale',
        healthy: ok,
        lastSuccessAt: last,
      };
    }
    const mature = systemSince !== null && now.getTime() - systemSince.getTime() > maxAgeMs;
    return { name, status: 'never', healthy: !mature, lastSuccessAt: null };
  });
  return { healthy: crons.every((c) => c.healthy), crons };
}
