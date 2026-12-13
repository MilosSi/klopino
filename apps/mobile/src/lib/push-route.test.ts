import { routeForPush } from './push-route';

describe('routeForPush (notification tap → screen)', () => {
  const id = '018f9a1e-0000-7000-8000-000000000001';

  it('routes every kind to its screen', () => {
    expect(routeForPush({ kind: 'WINDOW_REMINDER', subjectId: id })).toEqual({
      pathname: '/reservations',
    });
    expect(routeForPush({ kind: 'NO_SHOW_QUESTION', subjectId: id })).toEqual({
      pathname: '/dispute/new/[reservationId]',
      params: { reservationId: id },
    });
    expect(routeForPush({ kind: 'VENUE_CANCELLED', subjectId: id })).toEqual({
      pathname: '/reservations',
    });
    expect(routeForPush({ kind: 'OFFER_PUBLISHED', subjectId: id })).toEqual({
      pathname: '/offer/[dailyOfferId]',
      params: { dailyOfferId: id },
    });
    expect(routeForPush({ kind: 'BAN_LIFTED', subjectId: id })).toEqual({
      pathname: '/profile',
    });
    expect(routeForPush({ kind: 'RATE_REMINDER', subjectId: id })).toEqual({
      pathname: '/reservations',
    });
    expect(routeForPush({ kind: 'PRIORITY_EARNED', subjectId: id })).toEqual({
      pathname: '/profile',
    });
    expect(routeForPush({ kind: 'PRIORITY_RESERVED', subjectId: id })).toEqual({
      pathname: '/reservations',
    });
    expect(routeForPush({ kind: 'DISPUTE_RESOLVED', subjectId: id })).toEqual({
      pathname: '/dispute/[disputeId]',
      params: { disputeId: id },
    });
    expect(routeForPush({ kind: 'DISPUTE_OVERRIDDEN', subjectId: id })).toEqual({
      pathname: '/dispute/[disputeId]',
      params: { disputeId: id },
    });
  });

  it('garbage payload → null (never crash on a malformed notification)', () => {
    expect(routeForPush({ kind: 'NOPE', subjectId: id })).toBeNull();
    expect(routeForPush({})).toBeNull();
    expect(routeForPush(undefined)).toBeNull();
  });
});
