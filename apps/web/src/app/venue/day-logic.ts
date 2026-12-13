import type { ReservationStatus } from '@so/contracts';

/** Semantic pill tone — mirrors the design-system status mapping (spec §2). */
export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export function statusTone(status: ReservationStatus): StatusTone {
  switch (status) {
    case 'RESERVED':
      return 'warning';
    case 'COLLECTED':
      return 'success';
    case 'NO_SHOW':
    case 'CANCELLED_LATE':
      return 'danger';
    case 'CANCELLED_ON_TIME':
    case 'CANCELLED_BY_VENUE':
      return 'info';
    case 'AUTO_CLOSED':
      return 'neutral';
    default: {
      const exhaustive: never = status;
      throw new Error(`Unhandled reservation status: ${String(exhaustive)}`);
    }
  }
}

export interface ReservationWindow {
  readonly windowStartUtc: Date;
  readonly windowEndUtc: Date;
  readonly noShowDeadlineUtc: Date;
}

/**
 * Where "now" falls relative to a reservation's pickup window. GRACE is the
 * span [windowEnd, noShowDeadline] in which the venue may still confirm a late
 * pickup or mark a no-show (the deadline itself is served by the API as data —
 * never recomputed here).
 */
export type WindowPhase = 'BEFORE' | 'OPEN' | 'GRACE' | 'CLOSED';

export function windowPhase(window: ReservationWindow, now: Date): WindowPhase {
  const t = now.getTime();
  if (t < window.windowStartUtc.getTime()) return 'BEFORE';
  if (t < window.windowEndUtc.getTime()) return 'OPEN';
  if (t <= window.noShowDeadlineUtc.getTime()) return 'GRACE';
  return 'CLOSED';
}

/**
 * Remaining time to a deadline as `MM:SS`, clamped at `00:00`. Partial seconds
 * round UP so the display never claims zero while time remains.
 */
export function formatCountdown(deadline: Date, now: Date): string {
  const remainingMs = Math.max(0, deadline.getTime() - now.getTime());
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(minutes)}:${pad(seconds)}`;
}

export interface DayRow {
  readonly status: ReservationStatus;
  readonly noShowDeadlineUtc: Date;
}

/**
 * A RESERVED row past its no-show deadline: nobody can act on it any more —
 * the auto-close cron (≤10 min) will book it as sold (O8). The UI must stop
 * calling it "waiting" the moment the deadline passes, not when the cron runs.
 */
export function isExpiredWaiting(row: DayRow, now: Date): boolean {
  return row.status === 'RESERVED' && now.getTime() > row.noShowDeadlineUtc.getTime();
}

/** Bag-consuming statuses: these bags are spoken for today (cancellations released theirs). */
function isCommitted(status: ReservationStatus): boolean {
  return (
    status === 'RESERVED' ||
    status === 'COLLECTED' ||
    status === 'AUTO_CLOSED' ||
    status === 'NO_SHOW'
  );
}

export interface DayCounts {
  readonly waiting: number;
  readonly collected: number;
  readonly noShow: number;
  /** Floor for the publish stepper: the total can never drop below this. */
  readonly committed: number;
}

/** The zero of `DayCounts` — for offers no reservation has touched yet. */
export const EMPTY_DAY_COUNTS: DayCounts = {
  waiting: 0,
  collected: 0,
  noShow: 0,
  committed: 0,
};

export interface OfferDayRow extends DayRow {
  readonly dailyOfferId: string;
}

/**
 * Per-offer counts: each category hero shows ITS OWN numbers — the
 * stat tiles, the stepper floor and the close-and-cancel warning must never
 * mix categories. Same semantics as `dayCounts`, applied per group; an offer
 * with no reservations has no entry (fall back to `EMPTY_DAY_COUNTS`).
 */
export function countsByOffer(rows: readonly OfferDayRow[], now: Date): Map<string, DayCounts> {
  const groups = new Map<string, OfferDayRow[]>();
  for (const row of rows) {
    const group = groups.get(row.dailyOfferId);
    if (group) group.push(row);
    else groups.set(row.dailyOfferId, [row]);
  }
  return new Map([...groups].map(([offerId, group]) => [offerId, dayCounts(group, now)]));
}

/** Live header counts: only the operationally interesting outcomes. */
export function dayCounts(rows: readonly DayRow[], now: Date): DayCounts {
  let waiting = 0;
  let collected = 0;
  let noShow = 0;
  let committed = 0;
  for (const row of rows) {
    if (row.status === 'RESERVED' && !isExpiredWaiting(row, now)) waiting += 1;
    else if (row.status === 'COLLECTED') collected += 1;
    else if (row.status === 'NO_SHOW') noShow += 1;
    if (isCommitted(row.status)) committed += 1;
  }
  return { waiting, collected, noShow, committed };
}

/**
 * The day is operationally over: the pickup window has ended and no waiting
 * reservation can still be served (each row's grace deadline is API data —
 * never recomputed here).
 */
export function dayFinished(windowEndUtc: Date, rows: readonly DayRow[], now: Date): boolean {
  if (now.getTime() <= windowEndUtc.getTime()) return false;
  return !rows.some((row) => row.status === 'RESERVED' && !isExpiredWaiting(row, now));
}
