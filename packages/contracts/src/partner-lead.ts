import { z } from 'zod';

// Public partner-lead form.
// This is a standalone B2B lead classification, NOT the db venue-type enum
// (@so/domain VENUE_TYPES): a lead is taken before any real venue record
// exists, and needs values (CHAIN, OTHER) with no analogue in the operational
// venue schema. Do not merge the two enums.
export const PARTNER_LEAD_VENUE_TYPES = [
  'BAKERY',
  'RESTAURANT',
  'CAFE',
  'PASTRY',
  'HOTEL',
  'CATERING',
  'CHAIN',
  'OTHER',
] as const;
export type PartnerLeadVenueType = (typeof PARTNER_LEAD_VENUE_TYPES)[number];

export const partnerLeadInputSchema = z.object({
  venueName: z.string().trim().min(1).max(120),
  contactName: z.string().trim().min(1).max(80),
  email: z.email().max(160),
  phone: z.string().trim().min(5).max(30),
  venueType: z.enum(PARTNER_LEAD_VENUE_TYPES),
  venueCount: z.number().int().min(1).default(1),
  address: z.string().trim().min(1).max(160),
  message: z.string().trim().max(1000).optional(),
  /**
   * HONEYPOT. Deliberately NOT validated as empty/absent here — rejecting a
   * filled honeypot with a 400 at the schema layer would hand an automated
   * client the exact signal it needs to adapt (schema errors are visible in
   * the response). The schema accepts any short string; the SERVICE layer is
   * what silently drops submissions where this is non-empty (logs + still
   * returns `{ ok: true }`), so a bot's feedback loop looks identical whether
   * it got caught or not.
   */
  website: z.string().max(200).optional(),
});
export type PartnerLeadInput = z.infer<typeof partnerLeadInputSchema>;

export const partnerLeadResultSchema = z.object({ ok: z.literal(true) });
export type PartnerLeadResult = z.infer<typeof partnerLeadResultSchema>;
