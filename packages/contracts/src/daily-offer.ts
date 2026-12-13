import { BAG_CATEGORIES, cancelReasonRequiresNote, VENUE_CANCEL_REASONS } from '@so/domain';
import { dailyOffers } from '@so/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

// NOTE: full row — internal use only. Before exposing a buyer-facing
// offer endpoint, serialize through a public DTO (.pick) like venuePublicSchema
// (id, venueId, date, bagCountRemaining, price, window, status) — keep
// internal counts like bagCountTotal/templateId off the public card.
// Scalar columns pinned explicitly — drizzle-zod can emit opaque `Buffer`
// types under this Zod 4 build (same treatment as venueResponseSchema).
export const dailyOfferResponseSchema = createSelectSchema(dailyOffers, {
  id: z.string(),
  venueId: z.string(),
  templateId: z.string().nullable(),
  // Every offer row names the category it sells — pinned to the domain
  // ladder so a raw/unknown DB value can never serialize through.
  category: z.enum(BAG_CATEGORIES),
  date: z.string(),
  bagCountTotal: z.number().int(),
  bagCountRemaining: z.number().int(),
  price: z.number().int(),
});
export type DailyOfferResponse = z.infer<typeof dailyOfferResponseSchema>;

// "danas 5 kesa" / "danas ništa" — venue's one-tap daily adjustment.
// `cancelReservations` (the venue cancels the day) additionally VENUE_CANCELs
// every still-RESERVED reservation of the offer — only meaningful when the day
// is being closed, so it is rejected on a non-zero total. When cancelling,
// `cancelReason` is mandatory (same enum as the single-reservation cancel)
// and `cancelReason` may only travel together with `cancelReservations:
// true` (a reason on a plain count adjust is a caller bug); OTHER additionally
// requires `cancelNote`, and `cancelNote` never travels without a reason.
export const dailyOfferAdjustRequestSchema = z
  .object({
    bagCountTotal: z.number().int().min(0),
    cancelReservations: z.boolean().optional(),
    cancelReason: z.enum(VENUE_CANCEL_REASONS).optional(),
    cancelNote: z.string().min(1).max(500).optional(),
  })
  .refine((req) => req.cancelReservations !== true || req.bagCountTotal === 0, {
    message: 'cancelReservations requires bagCountTotal 0 (the day closes)',
    path: ['cancelReservations'],
  })
  .refine((req) => req.cancelReservations !== true || req.cancelReason !== undefined, {
    message: 'cancelReservations requires a cancelReason',
    path: ['cancelReason'],
  })
  .refine((req) => req.cancelReason === undefined || req.cancelReservations === true, {
    message: 'cancelReason is only valid together with cancelReservations:true',
    path: ['cancelReason'],
  })
  .refine(
    (req) =>
      req.cancelReason === undefined ||
      !cancelReasonRequiresNote(req.cancelReason) ||
      req.cancelNote !== undefined,
    {
      message: 'cancelNote is required when cancelReason is OTHER',
      path: ['cancelNote'],
    },
  )
  .refine((req) => req.cancelNote === undefined || req.cancelReason !== undefined, {
    message: 'cancelNote is only valid together with a cancelReason',
    path: ['cancelNote'],
  });
export type DailyOfferAdjustRequest = z.infer<typeof dailyOfferAdjustRequestSchema>;

// Ad-hoc "objavi danas": publish TODAY's offers from the effective
// template even on a day the template skips. Counts are optional — the
// template lines' bagCounts are the server-side default. `counts` overrides
// per category (0 = skip that category today).
export const dailyOfferPublishRequestSchema = z.object({
  counts: z
    .array(z.object({ category: z.enum(BAG_CATEGORIES), bagCountTotal: z.number().int().min(0) }))
    .min(1)
    .refine((c) => new Set(c.map((x) => x.category)).size === c.length, {
      message: 'one count per category',
    })
    // Publishing nothing is not a publish: an all-zero body would insert no
    // offer at all and the service could only answer "already published".
    .refine((c) => c.some((x) => x.bagCountTotal > 0), {
      message: 'at least one category must publish a positive count',
    })
    .optional(),
});
export type DailyOfferPublishRequest = z.infer<typeof dailyOfferPublishRequestSchema>;

// ── Venue-facing daily-offer DTO ───────────────────────────────────────

// Venue staff see internal counts (bagCountTotal, remaining) but not templateId
// or other internal planning fields.
export const venueDailyOfferResponseSchema = dailyOfferResponseSchema.pick({
  id: true,
  venueId: true,
  category: true,
  date: true,
  bagCountTotal: true,
  bagCountRemaining: true,
  price: true,
  windowStartUtc: true,
  windowEndUtc: true,
  status: true,
});
export type VenueDailyOfferResponse = z.infer<typeof venueDailyOfferResponseSchema>;

// Query for the venue's daily-offer read (the dashboard's "today" card).
// `z.iso.date()` is not available in drizzle-zod's bundled Zod 4 — using regex.
export const dailyOfferListQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type DailyOfferListQuery = z.infer<typeof dailyOfferListQuerySchema>;
