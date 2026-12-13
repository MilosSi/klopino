import { z } from 'zod';

const dateRe = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Manager-dashboard query: ONE arbitrary from–to range
 * (inclusive Belgrade calendar dates). Presets (today / 7d / 30d / month) are
 * a client convenience that merely fill these fields. The comparison window is
 * never chosen — the API always compares with the same number of days
 * immediately before the range.
 */
export const overviewQuerySchema = z
  .object({
    venueId: z.uuid().optional(),
    from: z.string().regex(dateRe),
    to: z.string().regex(dateRe),
  })
  .refine((query) => query.from <= query.to, { message: 'from must not be after to' })
  .refine(
    (query) =>
      (Date.parse(`${query.to}T00:00:00Z`) - Date.parse(`${query.from}T00:00:00Z`)) / 86_400_000 <=
      366,
    { message: 'range too long' },
  );
export type OverviewQuery = z.infer<typeof overviewQuerySchema>;

export const attentionSignalSchema = z.object({
  kind: z.enum(['NO_OFFER_TODAY', 'HIGH_NO_SHOW', 'SOLD_OUT_TODAY']),
  venueId: z.uuid().nullable(),
  venueName: z.string().nullable(),
  value: z.number().nullable(),
});
export type AttentionSignalResponse = z.infer<typeof attentionSignalSchema>;

// KPI deltas vs the previous equal-length window: counts are relative change
// (0.12 = +12%), rates are percentage-POINT differences; null = no comparison.
// `previous` carries the raw comparison values so the UI can NAME them
// ("↑12% vs prethodnih 12 dana (1.107)") instead of a percent hanging in air.
export const overviewResponseSchema = z.object({
  bagsSold: z.number().int(),
  /** Total bags published (offer totals) in the range — sell-through context. */
  bagsPublished: z.number().int(),
  revenue: z.number().int(),
  pickupRate: z.number().nullable(),
  noShowRate: z.number().nullable(),
  /** sold / published, capped at 1; null before anything is published. */
  sellThroughRate: z.number().nullable(),
  /** Mission metric: bagsSold × CO2E_KG_PER_BAG (kg, served as data). */
  co2eSavedKg: z.number(),
  deltas: z.object({
    bagsSold: z.number().nullable(),
    revenue: z.number().nullable(),
    pickupRate: z.number().nullable(),
    noShowRate: z.number().nullable(),
    sellThroughRate: z.number().nullable(),
  }),
  previous: z.object({
    bagsSold: z.number().int(),
    revenue: z.number().int(),
    pickupRate: z.number().nullable(),
    noShowRate: z.number().nullable(),
    sellThroughRate: z.number().nullable(),
  }),
  /** Avg sold per weekday over the last 4 full weeks, Monday-first (7 entries). */
  weekdayAverages: z.array(z.number()),
  /** The resolved KPI window and its comparison window (Belgrade dates). */
  window: z.object({
    start: z.string(),
    end: z.string(),
    prevStart: z.string(),
    prevEnd: z.string(),
  }),
  /** Platform fees booked for the CURRENT calendar month (billing items). */
  platformFeeMonth: z.object({
    total: z.number().int(),
    bagFees: z.number().int(),
    monthlyFees: z.number().int(),
  }),
  /** Actionable signals for the "Traži pažnju" list — real data, no invented urgency. */
  attention: z.array(attentionSignalSchema),
  /** Sold + revenue per day across the SELECTED range (missing days are zeros). */
  trend: z.array(
    z.object({ date: z.string(), bagsSold: z.number().int(), revenue: z.number().int() }),
  ),
  /** Today's live state per accessible venue. */
  venuesToday: z.array(
    z.object({
      venueId: z.uuid(),
      name: z.string(),
      published: z.number().int(),
      remaining: z.number().int(),
      reserved: z.number().int(),
      collected: z.number().int(),
      noShow: z.number().int(),
    }),
  ),
});
export type OverviewResponse = z.infer<typeof overviewResponseSchema>;
