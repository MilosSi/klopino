import { describe, expect, it } from 'vitest';
import { priorityTokenResponseSchema, priorityTokenTargetRequestSchema } from './priority-token';
import { PUSH_KINDS } from './push';

const ID = '01890b2e-4c6a-7000-8000-000000000001';

describe('priorityTokenResponseSchema (O13)', () => {
  const base = {
    id: ID,
    source: 'LATE_VENUE_CANCEL',
    expiresAt: new Date('2026-08-20T10:00:00Z'),
    target: null,
  };
  it('accepts an unaimed token and an armed one (venue + name for the list)', () => {
    expect(priorityTokenResponseSchema.safeParse(base).success).toBe(true);
    expect(
      priorityTokenResponseSchema.safeParse({
        ...base,
        source: 'DISPUTE_WON',
        target: { venueId: ID, venueName: 'Pekara Ogled' },
      }).success,
    ).toBe(true);
  });
  it('rejects an unknown source and a partial target', () => {
    expect(priorityTokenResponseSchema.safeParse({ ...base, source: 'GIFT' }).success).toBe(false);
    expect(
      priorityTokenResponseSchema.safeParse({ ...base, target: { venueId: ID } }).success,
    ).toBe(false);
  });
});

describe('priorityTokenTargetRequestSchema', () => {
  it('accepts a venue id, rejects junk', () => {
    expect(priorityTokenTargetRequestSchema.safeParse({ venueId: ID }).success).toBe(true);
    expect(priorityTokenTargetRequestSchema.safeParse({ venueId: '42' }).success).toBe(false);
    expect(priorityTokenTargetRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe('PUSH_KINDS carries the two O13 sends', () => {
  it('includes PRIORITY_EARNED and PRIORITY_RESERVED', () => {
    expect(PUSH_KINDS).toContain('PRIORITY_EARNED');
    expect(PUSH_KINDS).toContain('PRIORITY_RESERVED');
  });
});
