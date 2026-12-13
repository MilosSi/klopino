import { describe, expect, it } from 'vitest';
import {
  PARTNER_LEAD_VENUE_TYPES,
  partnerLeadInputSchema,
  partnerLeadResultSchema,
} from './partner-lead';

const valid = {
  venueName: 'Pekara Ogled',
  contactName: 'Ana Anić',
  email: 'ana@primer.test',
  phone: '+381601234567',
  venueType: 'BAKERY',
  venueCount: 2,
  address: 'Cara Dušana 12, Beograd',
  message: 'Uglavnom kifle i burek.',
};

describe('partnerLeadInputSchema', () => {
  it('accepts a fully valid submission', () => {
    const parsed = partnerLeadInputSchema.parse(valid);
    expect(parsed.venueName).toBe('Pekara Ogled');
    expect(parsed.venueType).toBe('BAKERY');
    expect(parsed.venueCount).toBe(2);
  });

  it('defaults venueCount to 1 when omitted', () => {
    const { venueCount: _drop, ...rest } = valid;
    const parsed = partnerLeadInputSchema.parse(rest);
    expect(parsed.venueCount).toBe(1);
  });

  it('message is optional', () => {
    const { message: _drop, ...rest } = valid;
    expect(partnerLeadInputSchema.safeParse(rest).success).toBe(true);
  });

  it('rejects an empty venueName', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, venueName: '' }).success).toBe(false);
  });

  it('rejects a venueName over 120 chars', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, venueName: 'x'.repeat(121) }).success).toBe(
      false,
    );
  });

  it('rejects an empty contactName', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, contactName: '' }).success).toBe(false);
  });

  it('rejects a malformed email', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(
      false,
    );
  });

  it('rejects a phone shorter than 5 chars', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, phone: '123' }).success).toBe(false);
  });

  it('rejects an unknown venueType', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, venueType: 'FOOD_TRUCK' }).success).toBe(
      false,
    );
  });

  it('accepts every declared venueType', () => {
    for (const venueType of PARTNER_LEAD_VENUE_TYPES) {
      expect(partnerLeadInputSchema.safeParse({ ...valid, venueType }).success).toBe(true);
    }
  });

  it('rejects venueCount 0 or negative or non-integer', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, venueCount: 0 }).success).toBe(false);
    expect(partnerLeadInputSchema.safeParse({ ...valid, venueCount: -1 }).success).toBe(false);
    expect(partnerLeadInputSchema.safeParse({ ...valid, venueCount: 1.5 }).success).toBe(false);
  });

  it('rejects an empty address', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, address: '' }).success).toBe(false);
  });

  it('rejects a message over 1000 chars', () => {
    expect(partnerLeadInputSchema.safeParse({ ...valid, message: 'x'.repeat(1001) }).success).toBe(
      false,
    );
  });

  // Honeypot ("website"): a bot fills it, a sighted human never does. It must
  // NOT reject at the schema level — a 400 here would tell an automated client
  // exactly which field betrayed it. The schema accepts any short string; the
  // SERVICE is what silently drops non-empty submissions (see
  // partner-lead.service.spec.ts / partner-lead.e2e-spec.ts).
  it('accepts a non-empty website (honeypot) at the schema level', () => {
    expect(
      partnerLeadInputSchema.safeParse({ ...valid, website: 'http://spam.example' }).success,
    ).toBe(true);
  });

  it('website is optional and absent by default', () => {
    const parsed = partnerLeadInputSchema.parse(valid);
    expect(parsed.website).toBeUndefined();
  });
});

describe('partnerLeadResultSchema', () => {
  it('is the literal ok:true envelope', () => {
    expect(partnerLeadResultSchema.parse({ ok: true })).toEqual({ ok: true });
    expect(partnerLeadResultSchema.safeParse({ ok: false }).success).toBe(false);
  });
});
