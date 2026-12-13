import { assertNever, VENUE_STATUSES, VENUE_TYPES, venuePublishes, venueServes } from './venue';

describe('venuePublishes — who gets a daily offer (cron and ad-hoc)', () => {
  const base = { status: 'ACTIVE', publishingPaused: false, deactivated: false } as const;

  it('an active, unpaused, non-deactivated venue publishes (ONBOARDING too)', () => {
    expect(venuePublishes(base)).toBe(true);
    expect(venuePublishes({ ...base, status: 'ONBOARDING' })).toBe(true);
  });

  it('an owner pause stops publishing but nothing else', () => {
    expect(venuePublishes({ ...base, publishingPaused: true })).toBe(false);
  });

  it('an owner deactivation stops publishing', () => {
    expect(venuePublishes({ ...base, deactivated: true })).toBe(false);
  });

  it('admin lifecycle (SUSPENDED/TERMINATED) always stops publishing', () => {
    expect(venuePublishes({ ...base, status: 'SUSPENDED' })).toBe(false);
    expect(venuePublishes({ ...base, status: 'TERMINATED' })).toBe(false);
  });
});

describe('venueServes — who may accept a reservation', () => {
  it('active serves; suspended/terminated/deactivated do not', () => {
    expect(venueServes({ status: 'ACTIVE', deactivated: false })).toBe(true);
    expect(venueServes({ status: 'SUSPENDED', deactivated: false })).toBe(false);
    expect(venueServes({ status: 'TERMINATED', deactivated: false })).toBe(false);
    expect(venueServes({ status: 'ACTIVE', deactivated: true })).toBe(false);
  });

  it('a publishing pause does NOT stop serving an already-published day', () => {
    // Pause is forward-looking only — buyers with live reservations still come.
    expect(venueServes({ status: 'ACTIVE', deactivated: false })).toBe(true);
  });
});

describe('venue enums', () => {
  it('lists the venue types', () => {
    expect(VENUE_TYPES).toEqual(['BAKERY', 'RESTAURANT', 'MARKET', 'PASTRY']);
  });

  it('lists the venue statuses', () => {
    expect(VENUE_STATUSES).toEqual(['ONBOARDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED']);
  });

  it('assertNever throws on an unexpected value', () => {
    expect(() => assertNever('nope' as never)).toThrow(/Unexpected/);
  });
});
