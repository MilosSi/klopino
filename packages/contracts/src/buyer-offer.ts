import { BAG_CATEGORIES, VENUE_TYPES } from '@so/domain';
import { z } from 'zod';

/** One live category line of a venue's day: what the picker chooses from. */
export const buyerCategoryOfferSchema = z.object({
  dailyOfferId: z.string(),
  category: z.enum(BAG_CATEGORIES),
  price: z.number().int(),
  bagCountRemaining: z.number().int(),
});
export type BuyerCategoryOffer = z.infer<typeof buyerCategoryOfferSchema>;

/**
 * Buyer browse card, grouped PER VENUE: a 2-category venue is ONE card
 * with a category picker, not two cards. All categories of a day share the same
 * pickup window (same template head), so window + cancel deadline live at the
 * group level.
 */
export const buyerOfferResponseSchema = z.object({
  date: z.string(),
  /** Min over the live categories — the card's „od X RSD". */
  priceFrom: z.number().int(),
  windowStartUtc: z.date(),
  windowEndUtc: z.date(),
  // The deadline a reservation made from this venue's day would have (domain
  // cancelCutoff = windowStart − 2h) — shown BEFORE reserving so the rule is
  // never a surprise; the client must not recompute it. Same window ⇒ same
  // cutoff for every category.
  cancellableUntil: z.date(),
  /** Ladder order (STANDARD → PREMIUM → GURMAN); sold-out lines stay (render disabled). */
  offers: z.array(buyerCategoryOfferSchema).min(1),
  venue: z.object({
    id: z.string(),
    name: z.string(),
    address: z.string(),
    lat: z.number(),
    lng: z.number(),
    type: z.enum(VENUE_TYPES),
    // Chain logo as a short-lived presigned GET URL (the storage KEY never
    // crosses the API); null when the chain has no logo — the card falls back
    // to the venue-type glyph.
    logoUrl: z.string().nullable(),
    // O12: the venue's own bag description; null → the app renders the
    // generic per-type copy.
    bagDescription: z.string().nullable(),
    // O14: average over VALID ratings (reservation currently COLLECTED); null
    // until the venue has RATING_PUBLIC_MIN of them — same rule for everyone.
    rating: z.object({ avg: z.number(), count: z.number().int() }).nullable(),
    // O15: the "Pouzdan lokal ✓" badge — carrot only, computed server-side.
    reliable: z.boolean(),
  }),
});
export type BuyerOfferResponse = z.infer<typeof buyerOfferResponseSchema>;

export const offerBrowseQuerySchema = z.object({
  type: z.enum(VENUE_TYPES).optional(),
});
export type OfferBrowseQuery = z.infer<typeof offerBrowseQuerySchema>;
