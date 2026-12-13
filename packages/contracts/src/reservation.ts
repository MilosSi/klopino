import {
  BAG_CATEGORIES,
  cancelReasonRequiresNote,
  COLLECTED_VIA,
  RESERVATION_STATUSES,
  VENUE_CANCEL_REASONS,
  VENUE_TYPES,
} from '@so/domain';
import { z } from 'zod';

// buyerId comes from the session; the buyer only picks an offer.
export const reservationCreateRequestSchema = z.object({
  dailyOfferId: z.uuid(),
});
export type ReservationCreateRequest = z.infer<typeof reservationCreateRequestSchema>;

// ── Venue-facing reservation DTOs ──────────────────────────────────────

// Whitelisted shape for venue staff — excludes buyer PII the venue must not see
// (buyerId, swipeLat, swipeLng, noShowMarkedAt). It DOES carry the buyer's
// display name + a MASKED phone: identifies who is at the counter and
// disambiguates two same-suffix collisions, without exposing the full number.
export const venueReservationResponseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(RESERVATION_STATUSES),
  collectedVia: z.enum(COLLECTED_VIA).nullable(),
  swipeAt: z.date().nullable(),
  createdAt: z.date(),
  windowStartUtc: z.date(),
  windowEndUtc: z.date(),
  // Deadline rules live in @so/domain; the web must never recompute them, so
  // the countdown target (windowEnd + 60min) crosses the boundary as data.
  noShowDeadlineUtc: z.date(),
  // The offer this reservation consumed — the kasa shows WHICH bag
  // to hand over and what to ring up, and the day view groups counts per
  // category offer. Venue's own data (same join that serves the window).
  dailyOfferId: z.uuid(),
  category: z.enum(BAG_CATEGORIES),
  price: z.number().int(),
  buyerName: z.string(),
  buyerPhoneMasked: z.string(),
});
export type VenueReservationResponse = z.infer<typeof venueReservationResponseSchema>;

// Venue confirms pickup — only the two venue-initiated methods are allowed here;
// BUYER_SWIPE and ADMIN are not valid inputs from a venue-staff request.
export const confirmReservationRequestSchema = z.object({
  collectedVia: z.enum(['VENUE_CODE', 'PHONE_LOOKUP']),
});
export type ConfirmReservationRequest = z.infer<typeof confirmReservationRequestSchema>;

// Venue cancels a single RESERVED reservation (VENUE_CANCEL). `reason` is
// mandatory and constrained to the domain enum — never free text, so it feeds
// the reliability score cleanly; OTHER additionally requires `note` to carry
// the explanation the enum can't.
export const venueCancelReservationRequestSchema = z
  .object({
    reason: z.enum(VENUE_CANCEL_REASONS),
    note: z.string().min(1).max(500).optional(),
  })
  .refine((req) => !cancelReasonRequiresNote(req.reason) || req.note !== undefined, {
    message: 'note is required when reason is OTHER',
    path: ['note'],
  });
export type VenueCancelReservationRequest = z.infer<typeof venueCancelReservationRequestSchema>;

// Query params for the venue reservation lookup panel (date/code/phone filter).
// `z.iso.date()` is not available in drizzle-zod's bundled Zod 4 — using regex.
export const reservationLookupQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  code: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  // Min 4 digits: a shorter suffix matches too many buyers (enumeration risk).
  phoneSuffix: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
});
export type ReservationLookupQuery = z.infer<typeof reservationLookupQuerySchema>;

// ── Buyer-facing reservation DTOs ──────────────────────────────────────

// Whitelisted shape for the buyer — includes their own `code` and `swipeAt`
// but deliberately excludes venue-internal fields (noShowMarkedAt, buyerId).
export const buyerReservationResponseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(RESERVATION_STATUSES),
  collectedVia: z.enum(COLLECTED_VIA).nullable(),
  swipeAt: z.date().nullable(),
  windowStartUtc: z.date(),
  windowEndUtc: z.date(),
  // Deadline rules live in @so/domain (cancelCutoff = windowStart − 2h); the
  // buyer app renders and enforces the visible deadline from this value only —
  // it must never recompute the rule client-side.
  cancellableUntil: z.date(),
  // Dispute window (S7a): noShowMarkedAt + 24h, only while the reservation is
  // NO_SHOW — null otherwise. Gates the "Prijavi problem" entry in the app.
  disputableUntil: z.date().nullable(),
  // Collection grace (S2/S3): a bag may still be confirmed (swipe or code)
  // until windowEnd + 60min (@so/domain collectionDeadline); at that instant
  // the auto-close cron takes over. The karta renders its "window over —
  // confirm within m:ss" and "closing" states from THIS value only.
  collectableUntil: z.date(),
  // O14: the buyer's own stars (null until rated) and the rating deadline
  // (windowEnd + 48h, only while the reservation is COLLECTED, unrated and the
  // window is open — null otherwise). Both are data; the app never recomputes.
  rating: z.number().int().min(1).max(5).nullable(),
  rateableUntil: z.date().nullable(),
  // WHICH bag this is. O11 allows two reservations at the same venue on
  // the same day, so a Standard and a Gurman karta would otherwise differ only
  // by price. Same join that already serves the window and the price.
  category: z.enum(BAG_CATEGORIES),
  price: z.number().int(),
  venue: z.object({
    // The venue id links history back to TODAY'S offer ("Rezerviši ponovo").
    id: z.string(),
    name: z.string(),
    address: z.string(),
    lat: z.number(),
    lng: z.number(),
    type: z.enum(VENUE_TYPES),
    // Chain logo as a short-lived presigned GET URL (same contract as the offer
    // card); null → the app falls back to the venue-type glyph.
    logoUrl: z.string().nullable(),
  }),
});
export type BuyerReservationResponse = z.infer<typeof buyerReservationResponseSchema>;

export const buyerSwipeRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type BuyerSwipeRequest = z.infer<typeof buyerSwipeRequestSchema>;
