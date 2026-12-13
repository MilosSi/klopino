import { VENUE_STATUSES } from '@so/domain';
import { z } from 'zod';

/**
 * The anti-fraud Pregled (per-venue no-show rate vs the network,
 * >25% = red flag; dispute counts/outcomes; the ADMIN-ONLY reliability score
 * and the raw rating average with no public threshold). Numbers rank
 * suspicion for a HUMAN decision — nothing here punishes automatically.
 */
export const adminVenueMetricsSchema = z.object({
  venueId: z.uuid(),
  name: z.string(),
  chainName: z.string(),
  status: z.enum(VENUE_STATUSES),
  /** Sold outcomes (COLLECTED + AUTO_CLOSED — mirrors billing). */
  soldTotal: z.number().int(),
  noShowCount: z.number().int(),
  /** noShow / terminal outcomes; null before any outcome exists. */
  noShowRate: z.number().nullable(),
  /** Composite domain rule (isVenueRedFlag): no-show strictly above the 25%
   * product-rule threshold, OR reliability score above 0.5, OR an all-cancellations
   * venue (score null but venue-cancels exist). */
  redFlag: z.boolean(),
  disputesOpen: z.number().int(),
  /** PROVEN false no-shows: auto-resolved + admin-resolved in the buyer's
   * favour — the contractual counter (2 = raskid). */
  disputesProvenFalse: z.number().int(),
  disputesVenueFavour: z.number().int(),
  /** Weighted venue-cancel score normalised by volume; null = no data. */
  reliabilityScore: z.number().nullable(),
  /** VALID ratings (reservation currently COLLECTED) — internal view, no
   * public >=20 threshold here. Null when none exist. */
  rating: z.object({ avg: z.number(), count: z.number().int() }).nullable(),
});
export type AdminVenueMetrics = z.infer<typeof adminVenueMetricsSchema>;

export const adminMetricsResponseSchema = z.object({
  /** The comparison baseline: no-show share across ALL venues. */
  networkNoShowRate: z.number().nullable(),
  redFlagCount: z.number().int(),
  /** Worst first: red flags, then by no-show rate desc, no-data last. */
  venues: z.array(adminVenueMetricsSchema),
});
export type AdminMetricsResponse = z.infer<typeof adminMetricsResponseSchema>;
