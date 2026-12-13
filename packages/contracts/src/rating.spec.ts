import { describe, expect, it } from 'vitest';
import { buyerOfferResponseSchema } from './buyer-offer';
import { ratingCreateRequestSchema } from './rating';
import { buyerReservationResponseSchema } from './reservation';

const RESERVATION_ID = '01890b2e-4c6a-7000-8000-000000000001';

describe('ratingCreateRequestSchema (O14)', () => {
  it('accepts a reservation id + integer stars 1..5', () => {
    for (const stars of [1, 2, 3, 4, 5]) {
      expect(
        ratingCreateRequestSchema.safeParse({ reservationId: RESERVATION_ID, stars }).success,
      ).toBe(true);
    }
  });

  it('rejects out-of-range, fractional and missing stars', () => {
    for (const stars of [0, 6, -1, 3.5, '4', undefined]) {
      expect(
        ratingCreateRequestSchema.safeParse({ reservationId: RESERVATION_ID, stars }).success,
      ).toBe(false);
    }
  });

  it('rejects a non-uuid reservation id', () => {
    expect(ratingCreateRequestSchema.safeParse({ reservationId: '42', stars: 5 }).success).toBe(
      false,
    );
  });
});

describe('buyer DTOs carry rating data (rules as data, never recomputed)', () => {
  it('buyerReservationResponseSchema: rating + rateableUntil, both nullable', () => {
    const shape = buyerReservationResponseSchema.shape;
    expect(shape.rating.safeParse(4).success).toBe(true);
    expect(shape.rating.safeParse(null).success).toBe(true);
    expect(shape.rating.safeParse(0).success).toBe(false);
    expect(shape.rateableUntil.safeParse(new Date()).success).toBe(true);
    expect(shape.rateableUntil.safeParse(null).success).toBe(true);
  });

  it('buyerOfferResponseSchema venue: aggregate rating (nullable under the public min) + reliable badge', () => {
    const venueShape = buyerOfferResponseSchema.shape.venue.shape;
    expect(venueShape.rating.safeParse({ avg: 4.6, count: 23 }).success).toBe(true);
    expect(venueShape.rating.safeParse(null).success).toBe(true);
    expect(venueShape.rating.safeParse({ avg: 4.6 }).success).toBe(false);
    expect(venueShape.reliable.safeParse(true).success).toBe(true);
    expect(venueShape.reliable.safeParse('yes').success).toBe(false);
  });
});
