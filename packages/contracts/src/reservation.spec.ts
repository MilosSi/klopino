import { VENUE_CANCEL_REASONS } from '@so/domain';
import { describe, expect, it } from 'vitest';
import { buyerReservationResponseSchema, venueCancelReservationRequestSchema } from './reservation';

describe('venueCancelReservationRequestSchema', () => {
  it('accepts every VENUE_CANCEL_REASONS value (note omitted for non-OTHER)', () => {
    for (const reason of VENUE_CANCEL_REASONS) {
      const body = reason === 'OTHER' ? { reason, note: 'Objašnjenje.' } : { reason };
      expect(venueCancelReservationRequestSchema.safeParse(body).success).toBe(true);
    }
  });

  it('rejects a missing reason', () => {
    expect(venueCancelReservationRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an unknown reason string', () => {
    expect(
      venueCancelReservationRequestSchema.safeParse({ reason: 'NOT_A_REAL_REASON' }).success,
    ).toBe(false);
  });

  it('rejects OTHER without a note', () => {
    expect(venueCancelReservationRequestSchema.safeParse({ reason: 'OTHER' }).success).toBe(false);
  });

  it('rejects OTHER with an empty-string note', () => {
    expect(
      venueCancelReservationRequestSchema.safeParse({ reason: 'OTHER', note: '' }).success,
    ).toBe(false);
  });

  it('accepts OTHER with a note', () => {
    expect(
      venueCancelReservationRequestSchema.safeParse({
        reason: 'OTHER',
        note: 'Radnik je pogrešio.',
      }).success,
    ).toBe(true);
  });

  it('accepts a note of exactly 500 chars (the max)', () => {
    expect(
      venueCancelReservationRequestSchema.safeParse({ reason: 'OTHER', note: 'x'.repeat(500) })
        .success,
    ).toBe(true);
  });

  it('rejects a note longer than 500 chars', () => {
    expect(
      venueCancelReservationRequestSchema.safeParse({ reason: 'OTHER', note: 'x'.repeat(501) })
        .success,
    ).toBe(false);
  });

  it('accepts a non-OTHER reason WITH a note (extra context allowed)', () => {
    expect(
      venueCancelReservationRequestSchema.safeParse({
        reason: 'VENUE_CLOSED',
        note: 'Zatvoreno zbog kvara.',
      }).success,
    ).toBe(true);
  });
});

describe('buyerReservationResponseSchema', () => {
  const base = {
    id: '019795b1-0000-7000-8000-000000000001',
    code: '4471',
    status: 'RESERVED',
    collectedVia: null,
    swipeAt: null,
    windowStartUtc: new Date('2026-07-14T17:30:00Z'),
    windowEndUtc: new Date('2026-07-14T18:30:00Z'),
    // Cancel-cutoff rule (windowStart − 2h) lives in @so/domain; the client must
    // receive it as data, never recompute it.
    cancellableUntil: new Date('2026-07-14T15:30:00Z'),
    collectableUntil: new Date('2026-07-14T19:30:00Z'),
    disputableUntil: null,
    rating: null,
    rateableUntil: null,
    category: 'STANDARD',
    price: 400,
    venue: {
      id: '01890b2e-4c6a-7000-8000-0000000000aa',
      name: 'Pekara Ogled',
      address: 'Cara Dušana 42, Dorćol',
      lat: 44.82,
      lng: 20.46,
      type: 'BAKERY',
      logoUrl: null,
    },
  };

  it('accepts the full buyer shape (deadline as data + venue type/logo)', () => {
    expect(buyerReservationResponseSchema.safeParse(base).success).toBe(true);
  });

  it('rejects a response missing cancellableUntil', () => {
    const { cancellableUntil: _omitted, ...rest } = base;
    expect(buyerReservationResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('carries disputableUntil as data (null unless NO_SHOW)', () => {
    expect(buyerReservationResponseSchema.parse(base).disputableUntil).toBeNull();
    expect(
      buyerReservationResponseSchema.safeParse({
        ...base,
        status: 'NO_SHOW',
        disputableUntil: new Date('2026-07-15T18:30:00Z'),
      }).success,
    ).toBe(true);
    const { disputableUntil: _omitted, ...rest } = base;
    expect(buyerReservationResponseSchema.safeParse(rest).success).toBe(false);
  });

  // O11 lets a buyer hold two reservations at the SAME venue on the same
  // day — without the category the two cards differ only by price.
  it('carries the bag category of the reserved offer', () => {
    expect(buyerReservationResponseSchema.parse(base).category).toBe('STANDARD');
    expect(
      buyerReservationResponseSchema.parse({ ...base, category: 'GURMAN', price: 800 }).category,
    ).toBe('GURMAN');
  });

  it('rejects a response missing category', () => {
    const { category: _omitted, ...rest } = base;
    expect(buyerReservationResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects an unknown category value', () => {
    expect(buyerReservationResponseSchema.safeParse({ ...base, category: 'DELUXE' }).success).toBe(
      false,
    );
  });

  it('rejects a venue missing type/logoUrl', () => {
    const { type: _type, logoUrl: _logo, ...venue } = base.venue;
    expect(buyerReservationResponseSchema.safeParse({ ...base, venue }).success).toBe(false);
  });
});
