import { describe, expect, it } from 'vitest';
import { parseDailyOfferWire, parseReservationWire } from './venue-day';

describe('parseReservationWire', () => {
  const wire = {
    id: '0192f0c0-0000-7000-8000-000000000000',
    code: '1234',
    status: 'RESERVED' as const,
    collectedVia: null,
    swipeAt: null,
    createdAt: '2026-07-03T10:00:00.000Z',
    windowStartUtc: '2026-07-03T17:30:00.000Z',
    windowEndUtc: '2026-07-03T18:30:00.000Z',
    noShowDeadlineUtc: '2026-07-03T19:30:00.000Z',
    dailyOfferId: '0192f0c0-0000-7000-8000-00000000000b',
    category: 'STANDARD' as const,
    price: 400,
    buyerName: 'Ana Anić',
    buyerPhoneMasked: '+3816•••••67',
  };

  it('revives the UTC timestamps as Date objects', () => {
    const parsed = parseReservationWire(wire);
    expect(parsed.windowEndUtc).toBeInstanceOf(Date);
    expect(parsed.noShowDeadlineUtc.getTime()).toBe(Date.parse('2026-07-03T19:30:00.000Z'));
    expect(parsed.swipeAt).toBeNull();
  });

  it('revives a present swipeAt', () => {
    const parsed = parseReservationWire({ ...wire, swipeAt: '2026-07-03T18:00:00.000Z' });
    expect(parsed.swipeAt?.getTime()).toBe(Date.parse('2026-07-03T18:00:00.000Z'));
  });
});

describe('parseDailyOfferWire', () => {
  it('revives window timestamps and keeps the calendar date a string', () => {
    const parsed = parseDailyOfferWire({
      id: '0192f0c0-0000-7000-8000-000000000001',
      venueId: '0192f0c0-0000-7000-8000-000000000002',
      category: 'STANDARD' as const,
      date: '2026-07-03',
      bagCountTotal: 5,
      bagCountRemaining: 3,
      price: 400,
      windowStartUtc: '2026-07-03T17:30:00.000Z',
      windowEndUtc: '2026-07-03T18:30:00.000Z',
      status: 'PUBLISHED' as const,
    });
    expect(parsed.date).toBe('2026-07-03');
    expect(parsed.windowStartUtc).toBeInstanceOf(Date);
    expect(parsed.windowEndUtc.getTime()).toBe(Date.parse('2026-07-03T18:30:00.000Z'));
  });
});
