import { RESERVATION_STATUSES } from '@so/contracts';
import { describe, expect, it } from 'vitest';
import {
  countsByOffer,
  dayCounts,
  dayFinished,
  EMPTY_DAY_COUNTS,
  formatCountdown,
  isExpiredWaiting,
  statusTone,
  windowPhase,
} from './day-logic';

const window = {
  windowStartUtc: new Date('2026-07-03T17:30:00Z'),
  windowEndUtc: new Date('2026-07-03T18:30:00Z'),
  noShowDeadlineUtc: new Date('2026-07-03T19:30:00Z'),
};

describe('windowPhase', () => {
  it('is BEFORE until the window opens', () => {
    expect(windowPhase(window, new Date('2026-07-03T12:00:00Z'))).toBe('BEFORE');
  });
  it('is OPEN inside the window (inclusive start, exclusive end)', () => {
    expect(windowPhase(window, new Date('2026-07-03T17:30:00Z'))).toBe('OPEN');
    expect(windowPhase(window, new Date('2026-07-03T18:29:59Z'))).toBe('OPEN');
  });
  it('is GRACE from windowEnd to the no-show deadline (no-show can be marked)', () => {
    expect(windowPhase(window, new Date('2026-07-03T18:30:00Z'))).toBe('GRACE');
    expect(windowPhase(window, new Date('2026-07-03T19:30:00Z'))).toBe('GRACE');
  });
  it('is CLOSED strictly after the deadline (exactly at the deadline still counts)', () => {
    expect(windowPhase(window, new Date('2026-07-03T19:30:00.001Z'))).toBe('CLOSED');
  });
});

describe('formatCountdown', () => {
  const deadline = new Date('2026-07-03T19:30:00Z');
  it('formats remaining time as MM:SS', () => {
    expect(formatCountdown(deadline, new Date('2026-07-03T18:30:00Z'))).toBe('60:00');
    expect(formatCountdown(deadline, new Date('2026-07-03T19:20:35Z'))).toBe('09:25');
    expect(formatCountdown(deadline, new Date('2026-07-03T19:29:59Z'))).toBe('00:01');
  });
  it('clamps at 00:00 once past the deadline', () => {
    expect(formatCountdown(deadline, new Date('2026-07-03T19:31:00Z'))).toBe('00:00');
  });
  it('rounds partial seconds up so it never shows 00:00 while time remains', () => {
    expect(formatCountdown(deadline, new Date('2026-07-03T19:29:59.500Z'))).toBe('00:01');
  });
});

describe('statusTone', () => {
  it('maps every reservation status to a semantic tone', () => {
    expect(statusTone('RESERVED')).toBe('warning');
    expect(statusTone('COLLECTED')).toBe('success');
    expect(statusTone('NO_SHOW')).toBe('danger');
    expect(statusTone('CANCELLED_LATE')).toBe('danger');
    expect(statusTone('CANCELLED_ON_TIME')).toBe('info');
    expect(statusTone('CANCELLED_BY_VENUE')).toBe('info');
    expect(statusTone('AUTO_CLOSED')).toBe('neutral');
  });
  it('is exhaustive over the enum (a new status must not fall through)', () => {
    for (const status of RESERVATION_STATUSES) {
      expect(() => statusTone(status)).not.toThrow();
    }
  });
});

describe('dayCounts', () => {
  const now = new Date('2026-07-05T15:00:00Z');
  const active = new Date('2026-07-05T16:00:00Z'); // deadline still ahead
  const expired = new Date('2026-07-05T14:00:00Z'); // deadline passed

  it('counts waiting / collected / no-show; cancellations and auto-closed are not "waiting"', () => {
    expect(
      dayCounts(
        [
          { status: 'RESERVED', noShowDeadlineUtc: active },
          { status: 'RESERVED', noShowDeadlineUtc: active },
          { status: 'COLLECTED', noShowDeadlineUtc: active },
          { status: 'NO_SHOW', noShowDeadlineUtc: active },
          { status: 'CANCELLED_ON_TIME', noShowDeadlineUtc: active },
          { status: 'CANCELLED_LATE', noShowDeadlineUtc: active },
          { status: 'AUTO_CLOSED', noShowDeadlineUtc: active },
        ],
        now,
      ),
    ).toEqual({ waiting: 2, collected: 1, noShow: 1, committed: 5 });
  });

  it('a RESERVED row past its no-show deadline is no longer "waiting" (auto-close pending) but stays committed', () => {
    expect(
      dayCounts(
        [
          { status: 'RESERVED', noShowDeadlineUtc: expired },
          { status: 'RESERVED', noShowDeadlineUtc: active },
        ],
        now,
      ),
    ).toEqual({ waiting: 1, collected: 0, noShow: 0, committed: 2 });
  });

  it('committed = bags spoken for today: reserved + collected + auto-closed + no-show; cancellations released theirs', () => {
    expect(
      dayCounts(
        [
          { status: 'RESERVED', noShowDeadlineUtc: active },
          { status: 'COLLECTED', noShowDeadlineUtc: active },
          { status: 'AUTO_CLOSED', noShowDeadlineUtc: expired },
          { status: 'NO_SHOW', noShowDeadlineUtc: expired },
          { status: 'CANCELLED_ON_TIME', noShowDeadlineUtc: active },
          { status: 'CANCELLED_BY_VENUE', noShowDeadlineUtc: active },
        ],
        now,
      ).committed,
    ).toBe(4);
  });

  it('is all zeros for an empty day', () => {
    expect(dayCounts([], now)).toEqual({ waiting: 0, collected: 0, noShow: 0, committed: 0 });
  });
});

describe('countsByOffer', () => {
  const now = new Date('2026-07-05T15:00:00Z');
  const active = new Date('2026-07-05T16:00:00Z');
  const expired = new Date('2026-07-05T14:00:00Z');

  it('groups per offer with the exact dayCounts semantics (expired waiting included)', () => {
    const map = countsByOffer(
      [
        { status: 'RESERVED', noShowDeadlineUtc: active, dailyOfferId: 'std' },
        { status: 'RESERVED', noShowDeadlineUtc: active, dailyOfferId: 'std' },
        { status: 'RESERVED', noShowDeadlineUtc: expired, dailyOfferId: 'std' },
        { status: 'COLLECTED', noShowDeadlineUtc: active, dailyOfferId: 'gur' },
        { status: 'RESERVED', noShowDeadlineUtc: active, dailyOfferId: 'gur' },
        { status: 'CANCELLED_ON_TIME', noShowDeadlineUtc: active, dailyOfferId: 'gur' },
      ],
      now,
    );
    expect(map.get('std')).toEqual({ waiting: 2, collected: 0, noShow: 0, committed: 3 });
    expect(map.get('gur')).toEqual({ waiting: 1, collected: 1, noShow: 0, committed: 2 });
  });

  it('an offer with no reservations has no entry — callers fall back to EMPTY_DAY_COUNTS', () => {
    expect(countsByOffer([], now).size).toBe(0);
    expect(EMPTY_DAY_COUNTS).toEqual({ waiting: 0, collected: 0, noShow: 0, committed: 0 });
  });
});

describe('isExpiredWaiting', () => {
  const now = new Date('2026-07-05T15:00:00Z');
  it('is true only for a RESERVED row past its no-show deadline', () => {
    expect(
      isExpiredWaiting(
        { status: 'RESERVED', noShowDeadlineUtc: new Date('2026-07-05T14:00:00Z') },
        now,
      ),
    ).toBe(true);
    expect(
      isExpiredWaiting(
        { status: 'RESERVED', noShowDeadlineUtc: new Date('2026-07-05T16:00:00Z') },
        now,
      ),
    ).toBe(false);
    expect(
      isExpiredWaiting(
        { status: 'AUTO_CLOSED', noShowDeadlineUtc: new Date('2026-07-05T14:00:00Z') },
        now,
      ),
    ).toBe(false);
  });
});

describe('dayFinished', () => {
  const windowEnd = new Date('2026-07-05T14:12:00Z');
  it('is false while the window is open', () => {
    expect(dayFinished(windowEnd, [], new Date('2026-07-05T14:00:00Z'))).toBe(false);
  });
  it('is false after the window while a waiting reservation can still be served (grace)', () => {
    expect(
      dayFinished(
        windowEnd,
        [{ status: 'RESERVED', noShowDeadlineUtc: new Date('2026-07-05T15:12:00Z') }],
        new Date('2026-07-05T14:30:00Z'),
      ),
    ).toBe(false);
  });
  it('is true after the window once nothing actionable remains', () => {
    expect(dayFinished(windowEnd, [], new Date('2026-07-05T14:30:00Z'))).toBe(true);
    expect(
      dayFinished(
        windowEnd,
        [
          { status: 'RESERVED', noShowDeadlineUtc: new Date('2026-07-05T15:12:00Z') },
          { status: 'COLLECTED', noShowDeadlineUtc: new Date('2026-07-05T15:12:00Z') },
        ],
        new Date('2026-07-05T15:30:00Z'),
      ),
    ).toBe(true);
  });
});
