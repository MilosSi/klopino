import { BUYER_STATUSES, RESERVATION_STATUSES, STRIKE_REASONS } from '@so/domain';
import { z } from 'zod';
import { priorityTokenResponseSchema } from './priority-token';

/**
 * GET /admin/buyers query — a browsable table:
 * `q` is OPTIONAL now (browse-all is intended; every access is admin-only and
 * logged). `q` matches email (ilike), name (ilike) or phone (normalized
 * digits, suffix-tolerant so a local „06…" query hits „+3816…"). `status`
 * filters by EFFECTIVE status (the read-side `isBuyerBanned` rule — an
 * expired timed ban counts as ACTIVE).
 */
export const adminBuyerListQuerySchema = z.object({
  q: z.string().max(200).optional(),
  status: z.enum(BUYER_STATUSES).optional(),
  sort: z.enum(['memberSince', 'savedMeals', 'name']).default('memberSince'),
  // Query params arrive as strings — stringbool parses "true"/"false" safely
  // (a plain coerce.boolean would turn "false" into true). Default true: the
  // default sort is memberSince and newest members come first.
  desc: z.stringbool().default(true),
  // Upper bound keeps a hostile page=10^12 from producing a giant OFFSET.
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type AdminBuyerListQuery = z.infer<typeof adminBuyerListQuerySchema>;

/**
 * One table row — whitelisted identity fields only. The phone is pre-masked at
 * the service layer; the raw phone NEVER crosses this boundary (unknown keys
 * are stripped, and the e2e asserts no raw phone in the body).
 */
export const adminBuyerListItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  phoneMasked: z.string(),
  status: z.enum(BUYER_STATUSES),
  /** isBuyerBanned() applied server-side — an expired timed ban reads ACTIVE. */
  effectiveStatus: z.enum(BUYER_STATUSES),
  banExpiresAt: z.date().nullable(),
  /** buyers.createdAt — „član od". */
  memberSince: z.date(),
  /** Denormalized lifetime counter — the „Spaseno obroka" column. */
  savedMealsCount: z.number().int(),
  /** Live, unexpired, not-soft-deleted strikes — the „Strajkovi" column. */
  activeStrikes: z.number().int(),
});
export type AdminBuyerListItem = z.infer<typeof adminBuyerListItemSchema>;

/** GET /admin/buyers envelope — a page of rows plus the filter-pill counts. */
export const adminBuyerListResponseSchema = z.object({
  items: z.array(adminBuyerListItemSchema),
  /** Rows matching the active filters (drives pagination). */
  total: z.number().int(),
  /**
   * EFFECTIVE-status counts under the `q` filter (never the status filter),
   * so the pills always show the whole picture.
   */
  statusCounts: z.object({
    ACTIVE: z.number().int(),
    BANNED: z.number().int(),
  }),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminBuyerListResponse = z.infer<typeof adminBuyerListResponseSchema>;

/**
 * Admin buyer detail — whitelisted shape; phone is pre-masked at the service
 * layer (`+3816•••••12`) so the schema accepts any string rather than a phone
 * regex (the mask format already ensures PII is not transmitted in full).
 */
export const adminBuyerDetailSchema = z.object({
  id: z.uuid(),
  phoneMasked: z.string(),
  status: z.enum(BUYER_STATUSES),
  banExpiresAt: z.date().nullable(),
  activeStrikes: z.number().int(),
  recentOutcomes: z.array(
    z.object({
      reservationId: z.uuid(),
      status: z.enum(RESERVATION_STATUSES),
      /** ISO date string (YYYY-MM-DD) — formatted at the service layer. */
      date: z.string(),
      // The „gde i kada" view.
      venueName: z.string(),
      /** Short reservation code (rendered as „RZ-{code}"). */
      code: z.string(),
    }),
  ),
  /**
   * Grouped counts over ALL of the buyer's reservations. Every reservation
   * status maps into exactly one of collected/noShows/cancels/active via an
   * exhaustive switch in the service; totalReservations counts them all.
   */
  stats: z.object({
    totalReservations: z.number().int(),
    collected: z.number().int(),
    noShows: z.number().int(),
    cancels: z.number().int(),
  }),
  /** Top 5 venues by collected outcomes, most-collected first. */
  topVenues: z.array(
    z.object({
      venueName: z.string(),
      collectedCount: z.number().int(),
      /** ISO date string (YYYY-MM-DD) of the newest collected outcome. */
      lastCollectedAt: z.string(),
    }),
  ),
  name: z.string(),
  email: z.string(),
  /** emailVerifiedAt != null. */
  emailVerified: z.boolean(),
  /** buyers.createdAt — „član od". */
  memberSince: z.date(),
  savedMealsCount: z.number().int(),
  /**
   * Read-side truth (`isBuyerBanned`): an expired timed ban renders ACTIVE
   * even before the cron sweep normalizes the raw `status` column.
   */
  effectiveStatus: z.enum(BUYER_STATUSES),
  /**
   * Who paused this buyer, why and when — from the latest BUYER_BAN /
   * BUYER_AUTO_BAN audit row. `byName` null = system auto-ban. Only present
   * while effectiveStatus is BANNED.
   */
  banContext: z
    .object({
      reason: z.string().nullable(),
      byName: z.string().nullable(),
      at: z.date(),
    })
    .nullable(),
  /** ACTIVE strikes only (live and unexpired), newest first. */
  strikes: z.array(
    z.object({
      id: z.uuid(),
      reason: z.enum(STRIKE_REASONS),
      at: z.date(),
      expiresAt: z.date(),
    }),
  ),
  /** BAN_THRESHOLD from @so/domain — display data (me.service precedent). */
  banThreshold: z.number().int(),
  /** Still-RESERVED reservations, soonest pickup first. */
  activeReservations: z.array(
    z.object({
      id: z.uuid(),
      code: z.string(),
      status: z.enum(RESERVATION_STATUSES),
      venueName: z.string(),
      venueAddress: z.string(),
      /** ISO date string (YYYY-MM-DD). */
      date: z.string(),
      windowStartUtc: z.date(),
      windowEndUtc: z.date(),
      price: z.number().int(),
    }),
  ),
  /** Last 5 ratings; countsNow = the reservation is currently COLLECTED (O14). */
  lastRatings: z.array(
    z.object({
      stars: z.number().int(),
      venueName: z.string(),
      date: z.date(),
      countsNow: z.boolean(),
    }),
  ),
  /** LIVE priority tokens (O13) — same shape the buyer app sees. */
  priorityTokens: z.array(priorityTokenResponseSchema),
});
export type AdminBuyerDetail = z.infer<typeof adminBuyerDetailSchema>;

/** Request body for banning a buyer. `days` absent = permanent ban. */
export const buyerBanRequestSchema = z.object({
  reason: z.string().min(1).max(2000),
  days: z.number().int().positive().max(3650).optional(),
});
export type BuyerBanRequest = z.infer<typeof buyerBanRequestSchema>;
