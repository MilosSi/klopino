import {
  confirmReservationRequestSchema,
  venueReservationResponseSchema,
  reservationLookupQuerySchema,
} from './reservation';
import { venueProfileUpdateRequestSchema } from './venue';
import { offerTemplateUpdateRequestSchema } from './offer-template';

describe('venueReservationResponseSchema', () => {
  const base = {
    id: '0192f0c0-0000-7000-8000-000000000000',
    code: '1234',
    status: 'RESERVED' as const,
    collectedVia: null,
    swipeAt: null,
    createdAt: new Date(),
    windowStartUtc: new Date(),
    windowEndUtc: new Date(),
    noShowDeadlineUtc: new Date(),
    dailyOfferId: '0192f0c0-0000-7000-8000-00000000000b',
    category: 'GURMAN' as const,
    price: 800,
    buyerName: 'Ana Anić',
    buyerPhoneMasked: '+3816•••••67',
  };
  it('accepts the venue-facing shape', () => {
    expect(venueReservationResponseSchema.safeParse(base).success).toBe(true);
  });
  it('carries the offer linkage for the kasa: dailyOfferId + category + integer price', () => {
    const parsed = venueReservationResponseSchema.parse(base);
    expect(parsed.dailyOfferId).toBe('0192f0c0-0000-7000-8000-00000000000b');
    expect(parsed.category).toBe('GURMAN');
    expect(parsed.price).toBe(800);
  });
  it('requires category/price/dailyOfferId — the register cannot ring up a bag it cannot identify', () => {
    const { category: _c, ...withoutCategory } = base;
    expect(venueReservationResponseSchema.safeParse(withoutCategory).success).toBe(false);
    const { price: _p, ...withoutPrice } = base;
    expect(venueReservationResponseSchema.safeParse(withoutPrice).success).toBe(false);
    const { dailyOfferId: _o, ...withoutOffer } = base;
    expect(venueReservationResponseSchema.safeParse(withoutOffer).success).toBe(false);
    expect(venueReservationResponseSchema.safeParse({ ...base, category: 'MEGA' }).success).toBe(
      false,
    );
    expect(venueReservationResponseSchema.safeParse({ ...base, price: 799.5 }).success).toBe(false);
  });
  it('requires noShowDeadlineUtc — the countdown target is served as data, not recomputed client-side', () => {
    const { noShowDeadlineUtc: _omitted, ...withoutDeadline } = base;
    expect(venueReservationResponseSchema.safeParse(withoutDeadline).success).toBe(false);
  });
  it('carries buyerName + masked phone (S9) but strips geolocation, buyerId, full phone', () => {
    const parsed = venueReservationResponseSchema.parse({
      ...base,
      swipeLat: 44.8,
      swipeLng: 20.4,
      buyerId: 'secret',
      buyerPhone: '+381601234567',
    });
    expect(parsed.buyerName).toBe('Ana Anić');
    expect(parsed.buyerPhoneMasked).toBe('+3816•••••67');
    expect('swipeLat' in parsed).toBe(false);
    expect('swipeLng' in parsed).toBe(false);
    expect('buyerId' in parsed).toBe(false);
    expect('buyerPhone' in parsed).toBe(false);
  });
});
describe('confirmReservationRequestSchema', () => {
  it('accepts VENUE_CODE/PHONE_LOOKUP, rejects ADMIN/BUYER_SWIPE', () => {
    expect(confirmReservationRequestSchema.safeParse({ collectedVia: 'VENUE_CODE' }).success).toBe(
      true,
    );
    expect(
      confirmReservationRequestSchema.safeParse({ collectedVia: 'PHONE_LOOKUP' }).success,
    ).toBe(true);
    expect(confirmReservationRequestSchema.safeParse({ collectedVia: 'ADMIN' }).success).toBe(
      false,
    );
    expect(confirmReservationRequestSchema.safeParse({ collectedVia: 'BUYER_SWIPE' }).success).toBe(
      false,
    );
  });
});
describe('reservationLookupQuerySchema', () => {
  it('accepts optional date/code/phoneSuffix; rejects 3-digit code + bad date', () => {
    expect(reservationLookupQuerySchema.safeParse({}).success).toBe(true);
    expect(
      reservationLookupQuerySchema.safeParse({
        date: '2026-06-22',
        code: '1234',
        phoneSuffix: '5567',
      }).success,
    ).toBe(true);
    expect(reservationLookupQuerySchema.safeParse({ code: '123' }).success).toBe(false);
    expect(reservationLookupQuerySchema.safeParse({ date: 'nope' }).success).toBe(false);
  });

  it('phoneSuffix requires 4–6 digits (a 2-digit suffix matches too many buyers)', () => {
    expect(reservationLookupQuerySchema.safeParse({ phoneSuffix: '67' }).success).toBe(false);
    expect(reservationLookupQuerySchema.safeParse({ phoneSuffix: '123456' }).success).toBe(true);
    expect(reservationLookupQuerySchema.safeParse({ phoneSuffix: '1234567' }).success).toBe(false);
  });
});
describe('venueProfileUpdateRequestSchema', () => {
  it('is all-optional and rejects pib/status', () => {
    expect(venueProfileUpdateRequestSchema.safeParse({}).success).toBe(true);
    const parsed = venueProfileUpdateRequestSchema.parse({
      name: 'X',
      pib: '123',
      status: 'ACTIVE',
    });
    expect('pib' in parsed).toBe(false);
    expect('status' in parsed).toBe(false);
  });

  it('accepts the owner switches: publishingPaused and deactivated', () => {
    const parsed = venueProfileUpdateRequestSchema.parse({
      publishingPaused: true,
      deactivated: true,
    });
    expect(parsed.publishingPaused).toBe(true);
    expect(parsed.deactivated).toBe(true);
    expect(venueProfileUpdateRequestSchema.safeParse({ publishingPaused: 'da' }).success).toBe(
      false,
    );
  });

  it('accepts usesChainDefault (the venue picks its offer source)', () => {
    const parsed = venueProfileUpdateRequestSchema.parse({ usesChainDefault: false });
    expect(parsed.usesChainDefault).toBe(false);
    expect(venueProfileUpdateRequestSchema.safeParse({ usesChainDefault: 'ne' }).success).toBe(
      false,
    );
  });
});
describe('offerTemplateUpdateRequestSchema', () => {
  it('is partial', () => {
    expect(offerTemplateUpdateRequestSchema.safeParse({ bagCount: 5 }).success).toBe(true);
    expect(offerTemplateUpdateRequestSchema.safeParse({}).success).toBe(true);
  });
});
