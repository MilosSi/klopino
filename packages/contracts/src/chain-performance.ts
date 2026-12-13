import { z } from 'zod';
import {
  PERFORMANCE_ALERT_KINDS,
  PERFORMANCE_ALERT_SEVERITIES,
  VENUE_PERFORMANCE_STATUSES,
} from '@so/domain';

const dateRe = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Chain Performance query — the same range contract as /overview: ONE
 * inclusive from–to pair of Belgrade calendar dates; the comparison window is
 * never chosen, the API always uses the same number of days immediately before.
 */
export const chainPerformanceQuerySchema = z
  .object({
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
export type ChainPerformanceQuery = z.infer<typeof chainPerformanceQuerySchema>;

/** Sold = COLLECTED + AUTO_CLOSED (the billing invariant); rates null before data exists. */
const windowTotalsSchema = z.object({
  published: z.number().int(),
  sold: z.number().int(),
  revenue: z.number().int(),
  sellThroughRate: z.number().nullable(),
});

export const performanceAlertSchema = z.object({
  kind: z.enum(PERFORMANCE_ALERT_KINDS),
  venueId: z.uuid(),
  venueName: z.string(),
  severity: z.enum(PERFORMANCE_ALERT_SEVERITIES),
  /** Primary magnitude (pp / relative drop / rate — see @so/domain PerformanceAlert). */
  value: z.number(),
  current: z.number().nullable(),
  /** What `current` was measured against: previous window (drop kinds), chain average (benchmark kinds), or the threshold (HIGH_NO_SHOW). */
  baseline: z.number().nullable(),
});
export type PerformanceAlertResponse = z.infer<typeof performanceAlertSchema>;

export const venuePerformanceRowSchema = z.object({
  venueId: z.uuid(),
  name: z.string(),
  published: z.number().int(),
  sold: z.number().int(),
  revenue: z.number().int(),
  sellThroughRate: z.number().nullable(),
  noShowRate: z.number().nullable(),
  /** pp vs the chain-average sell-through; null = no benchmark (small sample / <2 eligible venues). */
  diffFromChainPp: z.number().nullable(),
  /** null = insufficient data — the UI must show „—", never a judgement. */
  status: z.enum(VENUE_PERFORMANCE_STATUSES).nullable(),
  previous: windowTotalsSchema,
  /** Counts are relative change (0.12 = +12%); sellThroughPp is a pp difference. */
  deltas: z.object({
    sold: z.number().nullable(),
    revenue: z.number().nullable(),
    sellThroughPp: z.number().nullable(),
  }),
});
export type VenuePerformanceRow = z.infer<typeof venuePerformanceRowSchema>;

export const performanceTrendPointSchema = z.object({
  date: z.string(),
  published: z.number().int(),
  sold: z.number().int(),
  revenue: z.number().int(),
});
export type PerformanceTrendPoint = z.infer<typeof performanceTrendPointSchema>;

export const chainPerformanceResponseSchema = z.object({
  /** The resolved KPI window and its comparison window (Belgrade dates). */
  window: z.object({
    start: z.string(),
    end: z.string(),
    prevStart: z.string(),
    prevEnd: z.string(),
  }),
  totals: windowTotalsSchema.extend({
    co2eSavedKg: z.number(),
    previous: windowTotalsSchema,
    deltas: z.object({
      sold: z.number().nullable(),
      revenue: z.number().nullable(),
      sellThroughPp: z.number().nullable(),
    }),
  }),
  /** active = venues with ≥1 published bag in the window; total = live venues. */
  locations: z.object({ active: z.number().int(), total: z.number().int() }),
  venues: z.array(venuePerformanceRowSchema),
  alerts: z.array(performanceAlertSchema),
  /** Per-day published + sold + revenue across the SELECTED range (missing days are zeros). */
  trend: z.array(performanceTrendPointSchema),
});
export type ChainPerformanceResponse = z.infer<typeof chainPerformanceResponseSchema>;

/** Lazy detail read for the venue dialog: the same per-day series for ONE venue. */
export const venuePerformanceTrendResponseSchema = z.object({
  trend: z.array(performanceTrendPointSchema),
});
export type VenuePerformanceTrendResponse = z.infer<typeof venuePerformanceTrendResponseSchema>;
