import { VENUE_STATUSES } from '@so/domain';
import { z } from 'zod';
import { boundedTrialDateSchema } from './chain';

/** Metrics block for a venue's no-show / dispute track record. */
export const venueMetricsSchema = z.object({
  noShowRate: z.number(),
  networkAvg: z.number(),
  provenFalseNoShows: z.number().int(),
  autoResolved: z.number().int(),
  // Weighted venue-cancellations per terminal reservation (@so/domain
  // reliabilityScore); null = no data yet; higher = worse.
  reliabilityScore: z.number().nullable(),
  // Total CANCELLED_BY_VENUE reservations (unweighted count, all reasons) —
  // pairs with reliabilityScore: lets admin see raw volume, and the red-flag
  // rule uses it to catch the all-cancellations/no-outcomes case (score null).
  venueCancelCount: z.number().int(),
});
export type VenueMetrics = z.infer<typeof venueMetricsSchema>;

/**
 * GET /admin/venues query — server-side filter + pagination,
 * same precedent as the dispute queue. `q` searches venue name, chain name and
 * the CHAIN PIB — the legal entity's („Pretraži lokal, lanac ili
 * PIB"); `status`/`chainId` narrow the list; sort supports only
 * SQL-expressible columns.
 */
export const adminVenueListQuerySchema = z.object({
  q: z.string().max(200).optional(),
  status: z.enum(VENUE_STATUSES).optional(),
  chainId: z.uuid().optional(),
  sort: z.enum(['name', 'createdAt', 'status']).default('name'),
  // Query params arrive as strings — stringbool parses "true"/"false" safely
  // (a plain coerce.boolean would turn "false" into true).
  desc: z.stringbool().default(false),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type AdminVenueListQuery = z.infer<typeof adminVenueListQuerySchema>;

/**
 * Admin venue list item — identity/lifecycle data ONLY, no metrics (the
 * anti-fraud Pregled owns metrics). Chain fields are nullable: a null chain
 * renders as „samostalan lokal".
 */
export const adminVenueListItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  chainId: z.uuid().nullable(),
  chainName: z.string().nullable(),
  address: z.string(),
  status: z.enum(VENUE_STATUSES),
  createdAt: z.date(),
  /** The venue's free-trial end; null = no trial started/ever. */
  trialEndsAt: z.date().nullable(),
});
export type AdminVenueListItem = z.infer<typeof adminVenueListItemSchema>;

/** GET /admin/venues envelope — a page of items plus the filter-pill counts. */
export const adminVenueListResponseSchema = z.object({
  items: z.array(adminVenueListItemSchema),
  /** Rows matching the active filters (drives pagination). */
  total: z.number().int(),
  /** Per-status counts under the q/chainId filters (status pills). */
  statusCounts: z.object({
    ACTIVE: z.number().int(),
    ONBOARDING: z.number().int(),
    SUSPENDED: z.number().int(),
    TERMINATED: z.number().int(),
  }),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminVenueListResponse = z.infer<typeof adminVenueListResponseSchema>;

/** Admin venue detail — status + derived risk metrics + trial end. */
export const adminVenueDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.enum(VENUE_STATUSES),
  metrics: venueMetricsSchema,
  trialEndsAt: z.date().nullable(),
});
export type AdminVenueDetail = z.infer<typeof adminVenueDetailSchema>;

/**
 * PATCH /admin/venues/:id/trial — manually set the venue's trial end
 * (a negotiated per-venue exception), or null to end/clear it. Audited as
 * VENUE_TRIAL_ADJUST with {old, new}.
 */
export const venueTrialAdjustRequestSchema = z.object({
  trialEndsAt: boundedTrialDateSchema.nullable(),
});
export type VenueTrialAdjustRequest = z.infer<typeof venueTrialAdjustRequestSchema>;

/**
 * Request body for venue lifecycle transitions (suspend / reactivate / terminate).
 * `reason` is optional — admin may omit it for routine actions; required for audit
 * trail quality; enforcement is a business policy, not schema-level.
 */
export const venueLifecycleRequestSchema = z.object({
  reason: z.string().max(2000).optional(),
});
export type VenueLifecycleRequest = z.infer<typeof venueLifecycleRequestSchema>;
