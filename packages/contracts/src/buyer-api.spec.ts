import { buyerOfferResponseSchema, offerBrowseQuerySchema } from './buyer-offer';
import { buyerReservationResponseSchema, buyerSwipeRequestSchema } from './reservation';

describe('buyerOfferResponseSchema (grouped per venue)', () => {
  const base = {
    date: '2026-06-22',
    priceFrom: 400,
    windowStartUtc: new Date(),
    windowEndUtc: new Date(),
    cancellableUntil: new Date(),
    offers: [
      {
        dailyOfferId: '018f-id-standard',
        category: 'STANDARD' as const,
        price: 400,
        bagCountRemaining: 3,
      },
      {
        dailyOfferId: '018f-id-gurman',
        category: 'GURMAN' as const,
        price: 800,
        bagCountRemaining: 1,
      },
    ],
    venue: {
      id: 'v1',
      name: 'Pekara',
      address: 'Ul 1',
      lat: 44.8,
      lng: 20.4,
      type: 'BAKERY' as const,
      logoUrl: null,
      bagDescription: null,
      rating: null,
      reliable: false,
    },
  };
  it('accepts a 2-category venue group', () => {
    expect(buyerOfferResponseSchema.safeParse(base).success).toBe(true);
  });
  it('rejects an empty offers array — a listed venue always has at least one category', () => {
    expect(buyerOfferResponseSchema.safeParse({ ...base, offers: [] }).success).toBe(false);
  });
  it('rejects an unknown category', () => {
    expect(
      buyerOfferResponseSchema.safeParse({
        ...base,
        offers: [{ ...base.offers[0], category: 'MYSTERY' }],
      }).success,
    ).toBe(false);
  });
  it('carries the would-be cancel deadline as DATA (windowStart − 2h, from domain)', () => {
    const { cancellableUntil: _c, ...withoutDeadline } = base;
    expect(buyerOfferResponseSchema.safeParse(withoutDeadline).success).toBe(false);
  });
  it('venue.logoUrl is a REQUIRED nullable presigned URL (chain logo on the card)', () => {
    expect(
      buyerOfferResponseSchema.safeParse({
        ...base,
        venue: { ...base.venue, logoUrl: 'https://storage.example/logo?sig=x' },
      }).success,
    ).toBe(true);
    const { logoUrl: _omit, ...venueWithout } = base.venue;
    void _omit;
    expect(buyerOfferResponseSchema.safeParse({ ...base, venue: venueWithout }).success).toBe(
      false,
    );
  });
  it('rejects a bad venue type', () => {
    expect(
      buyerOfferResponseSchema.safeParse({ ...base, venue: { ...base.venue, type: 'CAFE' } })
        .success,
    ).toBe(false);
  });
});

describe('offerBrowseQuerySchema', () => {
  it('type is optional and enum-checked', () => {
    expect(offerBrowseQuerySchema.safeParse({}).success).toBe(true);
    expect(offerBrowseQuerySchema.safeParse({ type: 'MARKET' }).success).toBe(true);
    expect(offerBrowseQuerySchema.safeParse({ type: 'CAFE' }).success).toBe(false);
  });
});

describe('buyerReservationResponseSchema', () => {
  const base = {
    id: '018f9a1e-0000-7000-8000-000000000000',
    code: '1234',
    status: 'RESERVED' as const,
    collectedVia: null,
    swipeAt: null,
    windowStartUtc: new Date(),
    windowEndUtc: new Date(),
    cancellableUntil: new Date(),
    collectableUntil: new Date(),
    disputableUntil: null,
    rating: null,
    rateableUntil: null,
    category: 'STANDARD' as const,
    price: 400,
    venue: {
      id: 'v1',
      name: 'Pekara',
      address: 'Ul 1',
      lat: 44.8,
      lng: 20.4,
      type: 'BAKERY' as const,
      logoUrl: null,
    },
  };
  it('keeps the buyer-own code and swipeAt', () => {
    const parsed = buyerReservationResponseSchema.parse(base);
    expect(parsed.code).toBe('1234');
    expect('swipeAt' in parsed).toBe(true);
  });
});

describe('buyerSwipeRequestSchema', () => {
  it('accepts in-range coords, rejects out-of-range', () => {
    expect(buyerSwipeRequestSchema.safeParse({ lat: 44.8, lng: 20.4 }).success).toBe(true);
    expect(buyerSwipeRequestSchema.safeParse({ lat: 99, lng: 20 }).success).toBe(false);
    expect(buyerSwipeRequestSchema.safeParse({ lat: 44 }).success).toBe(false);
  });
});
