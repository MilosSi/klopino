import { venues } from '@so/db/schema';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

// Base shape derived from the Drizzle `venues` table (single source of truth):
// columns, types and the `type` enum all come from the schema.
// Exported so venue-facing update schema can `.pick()` from it.
export const venueInsertSchema = createInsertSchema(venues);

/**
 * Request body for creating a venue — client-settable fields only, with
 * API-level validation refinements layered on top of the derived shape. chainId
 * comes from the authenticated chain owner's session, NEVER the body.
 */
export const venueCreateRequestSchema = venueInsertSchema
  .pick({
    name: true,
    type: true,
    address: true,
    lat: true,
    lng: true,
  })
  .extend({
    name: z.string().min(1).max(120),
    address: z.string().min(1).max(240),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  });
export type VenueCreateRequest = z.infer<typeof venueCreateRequestSchema>;

/**
 * A venue as its own staff see it — an explicit whitelist (no soft-delete or
 * bookkeeping timestamps; a future column stays private until listed here).
 * Never a public response: `venuePublicSchema`/`venueDetailResponseSchema`
 * pick further from it. Scalar columns are overridden explicitly: drizzle-zod
 * can emit opaque `Buffer` types for text/number/boolean/uuid columns under
 * this Zod 4 build, so they are pinned here and inherited by the picks.
 */
export const venueResponseSchema = createSelectSchema(venues, {
  id: z.string(),
  chainId: z.string(),
  name: z.string(),
  address: z.string(),
  // PIB belongs to the legal entity (chains.pib).
  // Kept nullable for history — no longer written.
  pib: z.string().nullable(),
  fiscalArticleName: z.string(),
  bagDescription: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  collectedBagsTotal: z.number().int(),
  usesChainDefault: z.boolean(),
  publishingPaused: z.boolean(),
  deactivated: z.boolean(),
}).pick({
  id: true,
  chainId: true,
  name: true,
  type: true,
  address: true,
  lat: true,
  lng: true,
  pib: true,
  fiscalArticleName: true,
  bagDescription: true,
  status: true,
  usesChainDefault: true,
  publishingPaused: true,
  deactivated: true,
  collectedBagsTotal: true,
  trialEndsAt: true,
  trialStartedAt: true,
  createdAt: true,
});
export type VenueResponse = z.infer<typeof venueResponseSchema>;

/**
 * Browse-safe venue shape for unauthenticated/buyer-facing responses. Explicitly
 * whitelists only what a buyer needs on the map/list — PII (`pib`,
 * `fiscalArticleName`), business metrics (`collectedBagsTotal`) and internal
 * fields (`chainId`, `createdAt`) are excluded by construction, so adding a
 * column to the table can never leak it.
 */
export const venuePublicSchema = venueResponseSchema.pick({
  id: true,
  name: true,
  type: true,
  address: true,
  lat: true,
  lng: true,
  status: true,
});
export type VenuePublic = z.infer<typeof venuePublicSchema>;

/**
 * Staff venue-shell list item (GET /venues): the browse-safe shape plus
 * `trialEndsAt`, which feeds the „Probni period do {datum}" pill in the venue
 * panel. Staff-only — venuePublicSchema itself stays buyer-safe and untouched.
 */
export const venueStaffListItemSchema = venuePublicSchema.extend({
  trialEndsAt: z.date().nullable(),
});
export type VenueStaffListItem = z.infer<typeof venueStaffListItemSchema>;

// ── Venue-facing venue DTOs ────────────────────────────────────────────

// Whitelisted detail view for venue staff/owners — includes operational fields
// (collectedBagsTotal, fiscalArticleName) but explicitly excludes billing-only
// chain-internal fields and soft-delete timestamps.
export const venueDetailResponseSchema = venueResponseSchema.pick({
  id: true,
  chainId: true,
  name: true,
  type: true,
  address: true,
  lat: true,
  lng: true,
  fiscalArticleName: true,
  bagDescription: true,
  status: true,
  usesChainDefault: true,
  publishingPaused: true,
  deactivated: true,
  collectedBagsTotal: true,
});
export type VenueDetailResponse = z.infer<typeof venueDetailResponseSchema>;

// Venue profile update — only the fields a VENUE_OWNER can change self-service.
// status/chainId/collectedBagsTotal are admin-only (pib is chain-level);
// the `.partial()` makes every picked field optional so a PATCH
// can touch one field at a time.
// usesChainDefault: the owner-facing switch between publishing from the
// chain default and the venue's own override (Ponuda screen).
// publishingPaused / deactivated: the owner switches — pause stops future
// publishing only (billing runs); deactivation hides the venue and stops the
// monthly fee for idle months. Admin lifecycle in `status` trumps both.
export const venueProfileUpdateRequestSchema = venueInsertSchema
  .pick({
    name: true,
    type: true,
    address: true,
    lat: true,
    lng: true,
    fiscalArticleName: true,
    bagDescription: true,
    usesChainDefault: true,
    publishingPaused: true,
    deactivated: true,
  })
  .extend({
    name: z.string().min(1).max(120),
    address: z.string().min(1).max(240),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    fiscalArticleName: z.string().min(1).max(120),
    // O12: venue-authored copy for the buyer offer detail; null clears it and
    // the app falls back to the generic per-type description.
    bagDescription: z.string().min(1).max(500).nullable(),
    usesChainDefault: z.boolean(),
    publishingPaused: z.boolean(),
    deactivated: z.boolean(),
  })
  .partial();
export type VenueProfileUpdateRequest = z.infer<typeof venueProfileUpdateRequestSchema>;
