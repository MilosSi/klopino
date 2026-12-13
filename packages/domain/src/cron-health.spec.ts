import { describe, expect, it } from 'vitest';
import { CRON_MAX_AGE_MINUTES, evaluateCronHealth, type CronHealth } from './cron-health';

const NOW = new Date('2026-08-19T12:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

function byName(crons: CronHealth[], name: string): CronHealth {
  const found = crons.find((c) => c.name === name);
  if (!found) throw new Error(`missing cron ${name}`);
  return found;
}

describe('evaluateCronHealth', () => {
  it('covers every cron in the expectations table, in table order', () => {
    const { crons } = evaluateCronHealth(new Map(), NOW, null);
    expect(crons.map((c) => c.name)).toEqual(Object.keys(CRON_MAX_AGE_MINUTES));
  });

  it('a success inside its own window is ok and healthy', () => {
    const last = minutesAgo(10); // auto-close window = 25 min
    const { healthy, crons } = evaluateCronHealth(
      new Map([['auto-close', last]]),
      NOW,
      minutesAgo(60 * 24),
    );
    const autoClose = byName(crons, 'auto-close');
    expect(autoClose.status).toBe('ok');
    expect(autoClose.healthy).toBe(true);
    expect(autoClose.lastSuccessAt).toEqual(last);
    // The other five have never run on a day-old system → some are unhealthy.
    expect(healthy).toBe(false);
  });

  it('a success exactly at the window edge is still ok', () => {
    const last = new Date(NOW.getTime() - CRON_MAX_AGE_MINUTES['auto-close'] * 60_000);
    const { crons } = evaluateCronHealth(new Map([['auto-close', last]]), NOW, null);
    expect(byName(crons, 'auto-close').status).toBe('ok');
  });

  it('a success one ms past the window is stale and unhealthy', () => {
    const last = new Date(NOW.getTime() - CRON_MAX_AGE_MINUTES['auto-close'] * 60_000 - 1);
    const { healthy, crons } = evaluateCronHealth(
      new Map([['auto-close', last]]),
      NOW,
      minutesAgo(60_000),
    );
    const autoClose = byName(crons, 'auto-close');
    expect(autoClose.status).toBe('stale');
    expect(autoClose.healthy).toBe(false);
    expect(autoClose.lastSuccessAt).toEqual(last);
    expect(healthy).toBe(false);
  });

  it('never on a fresh system: status never, but healthy (boot tolerance)', () => {
    // System is 5 minutes old — younger than every cron's window.
    const { healthy, crons } = evaluateCronHealth(new Map(), NOW, minutesAgo(5));
    for (const cron of crons) {
      expect(cron.status).toBe('never');
      expect(cron.healthy).toBe(true);
      expect(cron.lastSuccessAt).toBeNull();
    }
    expect(healthy).toBe(true);
  });

  it('never on a virgin database (systemSince null) is healthy', () => {
    const { healthy, crons } = evaluateCronHealth(new Map(), NOW, null);
    expect(crons.every((c) => c.status === 'never' && c.healthy)).toBe(true);
    expect(healthy).toBe(true);
  });

  it('never on a mature system is unhealthy', () => {
    // System older than auto-close's 25-minute window; auto-close never ran.
    const { healthy, crons } = evaluateCronHealth(
      new Map([['auto-publish', minutesAgo(10)]]),
      NOW,
      minutesAgo(26),
    );
    const autoClose = byName(crons, 'auto-close');
    expect(autoClose.status).toBe('never');
    expect(autoClose.healthy).toBe(false);
    expect(healthy).toBe(false);
  });

  it("never is judged against the cron's OWN window: monthly-invoice stays healthy for 35 days", () => {
    // System is 34 days old — mature for every cron except monthly-invoice.
    const { crons } = evaluateCronHealth(new Map(), NOW, minutesAgo(34 * 24 * 60));
    expect(byName(crons, 'monthly-invoice').healthy).toBe(true);
    expect(byName(crons, 'auto-close').healthy).toBe(false);

    // One minute past 35 days it pages.
    const { crons: later } = evaluateCronHealth(new Map(), NOW, minutesAgo(35 * 24 * 60 + 1));
    expect(byName(later, 'monthly-invoice').healthy).toBe(false);
  });

  it('all crons fresh → overall healthy true', () => {
    const map = new Map<string, Date>(
      Object.keys(CRON_MAX_AGE_MINUTES).map((name) => [name, minutesAgo(1)]),
    );
    const { healthy, crons } = evaluateCronHealth(map, NOW, minutesAgo(9999));
    expect(healthy).toBe(true);
    expect(crons.every((c) => c.status === 'ok' && c.healthy)).toBe(true);
  });

  it('an unknown heartbeat name is ignored — only table crons are reported', () => {
    const { crons } = evaluateCronHealth(
      new Map([['some-retired-cron', minutesAgo(1)]]),
      NOW,
      null,
    );
    expect(crons).toHaveLength(Object.keys(CRON_MAX_AGE_MINUTES).length);
    expect(crons.some((c) => (c.name as string) === 'some-retired-cron')).toBe(false);
  });
});
