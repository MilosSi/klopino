import type { BuyerReservationResponse } from '@so/contracts';
import {
  canCancel,
  canRate,
  formatCountdown,
  groupByBelgradeMonth,
  historySummary,
  impactFromMeals,
  reservationPhase,
  splitReservations,
  statusGroup,
} from './reservation-view';

function reservation(over: Partial<BuyerReservationResponse>): BuyerReservationResponse {
  return {
    id: '019795b1-0000-7000-8000-000000000001',
    code: '4471',
    status: 'RESERVED',
    collectedVia: null,
    swipeAt: null,
    windowStartUtc: new Date('2026-07-14T17:30:00Z'),
    windowEndUtc: new Date('2026-07-14T18:30:00Z'),
    cancellableUntil: new Date('2026-07-14T15:30:00Z'),
    collectableUntil: new Date('2026-07-14T19:30:00Z'),
    disputableUntil: null,
    rating: null,
    rateableUntil: null,
    category: 'STANDARD',
    price: 400,
    venue: {
      id: '019795b1-0000-7000-8000-0000000000b1',
      name: 'Pekara Ogled',
      address: 'Cara Dušana 42, Dorćol',
      lat: 44.82,
      lng: 20.46,
      type: 'BAKERY',
      logoUrl: null,
    },
    ...over,
  };
}

describe('formatCountdown (m:ss, live tick)', () => {
  it('renders minutes:seconds', () => {
    expect(formatCountdown(26 * 60_000)).toBe('26:00');
    expect(formatCountdown(9 * 60_000 + 5_000)).toBe('9:05');
  });

  it('switches to h:mm:ss above an hour (window can be hours away)', () => {
    expect(formatCountdown(129 * 60_000 + 59_000)).toBe('2:09:59');
    expect(formatCountdown(176 * 60_000 + 30_000)).toBe('2:56:30');
    expect(formatCountdown(60 * 60_000)).toBe('1:00:00');
  });

  it('59:59 is the last m:ss value before the hour switch', () => {
    expect(formatCountdown(59 * 60_000 + 59_000)).toBe('59:59');
  });

  it('clamps at zero — never a negative countdown', () => {
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-5_000)).toBe('0:00');
  });

  it('floors partial seconds (no 60s display)', () => {
    expect(formatCountdown(59_999)).toBe('0:59');
  });
});

describe('reservationPhase (display state from window data — no business rules)', () => {
  // Window 17:30–18:30, collectableUntil (API data) 19:30.
  const res = reservation({});
  it('before the window opens', () => {
    expect(reservationPhase(res, new Date('2026-07-14T17:29:59Z'))).toBe('before');
  });
  it('open from windowStart up to windowEnd', () => {
    expect(reservationPhase(res, new Date('2026-07-14T17:30:00Z'))).toBe('open');
    expect(reservationPhase(res, new Date('2026-07-14T18:29:59Z'))).toBe('open');
  });
  it('grace from windowEnd while the API collectableUntil holds (confirm still allowed)', () => {
    expect(reservationPhase(res, new Date('2026-07-14T18:30:00Z'))).toBe('grace');
    expect(reservationPhase(res, new Date('2026-07-14T19:29:59Z'))).toBe('grace');
  });
  it('closing once even the confirm grace is over (cron owns the outcome)', () => {
    expect(reservationPhase(res, new Date('2026-07-14T19:30:00Z'))).toBe('closing');
  });
});

describe('canCancel (driven by API cancellableUntil, never recomputed)', () => {
  const res = reservation({});
  it('true up to and including the deadline', () => {
    expect(canCancel(res, new Date('2026-07-14T15:30:00Z'))).toBe(true);
  });
  it('false after the deadline', () => {
    expect(canCancel(res, new Date('2026-07-14T15:30:01Z'))).toBe(false);
  });
  it('false for a non-RESERVED reservation', () => {
    expect(canCancel(reservation({ status: 'COLLECTED' }), new Date('2026-07-14T10:00:00Z'))).toBe(
      false,
    );
  });
});

describe('canRate (driven by API rateableUntil, never recomputed)', () => {
  const rateable = reservation({
    status: 'COLLECTED',
    rateableUntil: new Date('2026-07-16T18:30:00Z'),
  });
  it('open while unrated and before the API deadline', () => {
    expect(canRate(rateable, new Date('2026-07-16T18:30:00Z'))).toBe(true);
  });
  it('closed one second past the deadline', () => {
    expect(canRate(rateable, new Date('2026-07-16T18:30:01Z'))).toBe(false);
  });
  it('closed once rated (stars present, deadline gone)', () => {
    expect(
      canRate(
        reservation({ status: 'COLLECTED', rating: 4, rateableUntil: null }),
        new Date('2026-07-15T10:00:00Z'),
      ),
    ).toBe(false);
  });
  it('closed when the API sent no deadline (not collected / expired)', () => {
    expect(canRate(reservation({}), new Date('2026-07-14T10:00:00Z'))).toBe(false);
  });
});

describe('splitReservations (ALL active on the Aktivna tab + outcome history)', () => {
  it('every RESERVED is active (soonest window first); outcomes are history', () => {
    const later = reservation({
      id: '019795b1-0000-7000-8000-000000000002',
      windowStartUtc: new Date('2026-07-15T17:30:00Z'),
      windowEndUtc: new Date('2026-07-15T18:30:00Z'),
    });
    const collected = reservation({
      id: '019795b1-0000-7000-8000-000000000003',
      status: 'COLLECTED',
    });
    const soonest = reservation({});
    const { active, history } = splitReservations([later, collected, soonest]);
    expect(active.map((r) => r.id)).toEqual([soonest.id, later.id]);
    expect(history.map((r) => r.id)).toEqual([collected.id]);
  });

  it('two reservations for the SAME offer both stay active (O11 allows 2)', () => {
    const first = reservation({});
    const second = reservation({ id: '019795b1-0000-7000-8000-000000000002' });
    const { active, history } = splitReservations([second, first]);
    expect(active.length).toBe(2);
    expect(history).toEqual([]);
  });

  it('no RESERVED → no active, all history', () => {
    const collected = reservation({ status: 'COLLECTED' });
    const { active, history } = splitReservations([collected]);
    expect(active).toEqual([]);
    expect(history).toEqual([collected]);
  });

  it('history is sorted by window date (newest first) — createdAt order can interleave months', () => {
    const jun = reservation({
      id: '019795b1-0000-7000-8000-000000000011',
      status: 'COLLECTED',
      windowStartUtc: new Date('2026-06-10T17:30:00Z'),
    });
    const julA = reservation({
      id: '019795b1-0000-7000-8000-000000000012',
      status: 'COLLECTED',
      windowStartUtc: new Date('2026-07-01T17:30:00Z'),
    });
    const julB = reservation({
      id: '019795b1-0000-7000-8000-000000000013',
      status: 'NO_SHOW',
      windowStartUtc: new Date('2026-07-14T17:30:00Z'),
    });
    // Interleaved wire order → sorted for display, so month groups never split.
    const { history } = splitReservations([julA, jun, julB]);
    expect(history.map((r) => r.id)).toEqual([julB.id, julA.id, jun.id]);
    expect(groupByBelgradeMonth(history).map((g) => g.monthKey)).toEqual(['2026-07', '2026-06']);
  });

  it('empty list → empty state', () => {
    expect(splitReservations([])).toEqual({ active: [], history: [] });
  });
});

describe('statusGroup (history filter chips: Preuzeto / Otkazano / Isteklo)', () => {
  it('maps every outcome into its display group', () => {
    expect(statusGroup('COLLECTED')).toBe('collected');
    expect(statusGroup('CANCELLED_ON_TIME')).toBe('cancelled');
    expect(statusGroup('CANCELLED_LATE')).toBe('cancelled');
    expect(statusGroup('CANCELLED_BY_VENUE')).toBe('cancelled');
    expect(statusGroup('NO_SHOW')).toBe('expired');
    expect(statusGroup('AUTO_CLOSED')).toBe('expired');
    expect(statusGroup('RESERVED')).toBe('active');
  });
});

describe('historySummary (the two summary cards)', () => {
  it('counts collected bags and estimates saved kilograms (≈0.8 kg per bag)', () => {
    const rows = [
      reservation({ status: 'COLLECTED' }),
      reservation({ status: 'COLLECTED' }),
      reservation({ status: 'NO_SHOW' }),
    ];
    expect(historySummary(rows)).toEqual({ collectedCount: 2, savedKg: 2 });
  });

  it('rounds the kilogram estimate (47 bags → 38 kg)', () => {
    const rows = Array.from({ length: 47 }, () => reservation({ status: 'COLLECTED' }));
    expect(historySummary(rows).savedKg).toBe(38);
  });

  it('zero history → zeros', () => {
    expect(historySummary([])).toEqual({ collectedCount: 0, savedKg: 0 });
  });
});

describe('impactFromMeals (Profile "Tvoj učinak" — display estimates)', () => {
  it('47 meals → ≈38 kg food, ≈95 kg CO₂', () => {
    expect(impactFromMeals(47)).toEqual({ savedKg: 38, savedCo2Kg: 95 });
  });
  it('zero → zeros', () => {
    expect(impactFromMeals(0)).toEqual({ savedKg: 0, savedCo2Kg: 0 });
  });
});

describe('groupByBelgradeMonth (one card per month section)', () => {
  it('groups consecutive rows by Belgrade calendar month, order preserved', () => {
    const julA = reservation({ windowStartUtc: new Date('2026-07-14T17:30:00Z') });
    // 22:30Z on June 30 is already July 1 in Belgrade (CEST) — belongs to July.
    const julB = reservation({
      id: '019795b1-0000-7000-8000-000000000002',
      windowStartUtc: new Date('2026-06-30T22:30:00Z'),
    });
    const jun = reservation({
      id: '019795b1-0000-7000-8000-000000000003',
      windowStartUtc: new Date('2026-06-28T17:30:00Z'),
    });
    const groups = groupByBelgradeMonth([julA, julB, jun]);
    expect(groups.map((g) => g.rows.length)).toEqual([2, 1]);
    expect(groups[0]?.monthKey).toBe('2026-07');
    expect(groups[1]?.monthKey).toBe('2026-06');
  });

  it('empty input → no groups', () => {
    expect(groupByBelgradeMonth([])).toEqual([]);
  });
});
