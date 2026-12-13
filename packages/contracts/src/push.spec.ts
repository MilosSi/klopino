import { describe, expect, it } from 'vitest';
import {
  buyerNotificationSchema,
  PUSH_KINDS,
  pushTokenRegisterRequestSchema,
  pushTokenUnregisterRequestSchema,
  venueFollowResponseSchema,
} from './push';

describe('pushTokenRegisterRequestSchema', () => {
  it('accepts an Expo token + platform + locale, rejects unknown values', () => {
    expect(
      pushTokenRegisterRequestSchema.safeParse({
        token: 'ExponentPushToken[abc123]',
        platform: 'android',
        locale: 'sr',
      }).success,
    ).toBe(true);
    expect(
      pushTokenRegisterRequestSchema.safeParse({
        token: 'ExponentPushToken[abc123]',
        platform: 'web',
        locale: 'sr',
      }).success,
    ).toBe(false);
    // The server composes notification text — it must know the device language.
    expect(
      pushTokenRegisterRequestSchema.safeParse({
        token: 'ExponentPushToken[abc123]',
        platform: 'ios',
      }).success,
    ).toBe(false);
    expect(
      pushTokenRegisterRequestSchema.safeParse({
        token: 'ExponentPushToken[abc123]',
        platform: 'ios',
        locale: 'de',
      }).success,
    ).toBe(false);
  });
});

describe('pushTokenUnregisterRequestSchema', () => {
  it('requires the token', () => {
    expect(
      pushTokenUnregisterRequestSchema.safeParse({ token: 'ExponentPushToken[abc123]' }).success,
    ).toBe(true);
    expect(pushTokenUnregisterRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe('venueFollowResponseSchema (the „Pratiš" list)', () => {
  it('carries the venue card context (id, name, address, type, logoUrl, publish time)', () => {
    expect(
      venueFollowResponseSchema.safeParse({
        venueId: '018f9a1e-0000-7000-8000-000000000001',
        name: 'Pekara Ogled',
        address: 'Cara Dušana 42, Dorćol',
        type: 'BAKERY',
        logoUrl: null,
        usualPublishTime: '17:00',
      }).success,
    ).toBe(true);
    // No template yet → the app simply says nothing about the usual time.
    expect(
      venueFollowResponseSchema.safeParse({
        venueId: '018f9a1e-0000-7000-8000-000000000001',
        name: 'Pekara Ogled',
        address: 'Cara Dušana 42, Dorćol',
        type: 'BAKERY',
        logoUrl: null,
        usualPublishTime: null,
      }).success,
    ).toBe(true);
    expect(
      venueFollowResponseSchema.safeParse({
        venueId: 'not-a-uuid',
        name: 'X',
        address: 'A',
        type: 'BAKERY',
        logoUrl: null,
        usualPublishTime: null,
      }).success,
    ).toBe(false);
  });
});

describe('buyerNotificationSchema (the in-app inbox rows)', () => {
  const base = {
    id: '018f9a1e-0000-7000-8000-000000000001',
    kind: 'OFFER_PUBLISHED' as const,
    subjectId: '018f9a1e-0000-7000-8000-000000000002',
    title: 'Nove kese: Pekara Ogled',
    body: 'Upravo objavljeno — kese po 400 RSD, prozor 19:30–20:30. Požuri dok ima.',
    createdAt: new Date('2026-07-19T10:00:00Z'),
    seen: false,
  };

  it('carries the sent copy + the deep-link payload + seen state', () => {
    expect(buyerNotificationSchema.safeParse(base).success).toBe(true);
    const { seen: _s, ...withoutSeen } = base;
    expect(buyerNotificationSchema.safeParse(withoutSeen).success).toBe(false);
    expect(buyerNotificationSchema.safeParse({ ...base, kind: 'NOT_A_KIND' }).success).toBe(false);
  });
});

describe('PUSH_KINDS (notification payload kinds the app routes on)', () => {
  it('covers every send: the core sends + rating nudge + O13 token pair + admin override', () => {
    expect(PUSH_KINDS).toEqual([
      'WINDOW_REMINDER',
      'NO_SHOW_QUESTION',
      'VENUE_CANCELLED',
      'OFFER_PUBLISHED',
      'BAN_LIFTED',
      'DISPUTE_RESOLVED',
      // A changed decision is its own kind: the ledger is at-most-once per
      // (kind, subject, buyer), so reusing DISPUTE_RESOLVED would silently
      // swallow the override send for any dispute that already pushed.
      'DISPUTE_OVERRIDDEN',
      'RATE_REMINDER',
      'PRIORITY_EARNED',
      'PRIORITY_RESERVED',
    ]);
  });
});
