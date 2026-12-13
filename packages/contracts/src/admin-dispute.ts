import { DISPUTE_STATUSES, RESERVATION_STATUSES } from '@so/domain';
import { z } from 'zod';

/** GET /admin/disputes query — server-side filter + pagination. */
export const disputeQueueQuerySchema = z.object({
  filter: z.enum(['open', 'all']).default('open'),
  // Query params arrive as strings — coerce.
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type DisputeQueueQuery = z.infer<typeof disputeQueueQuerySchema>;

/**
 * Admin queue view — whitelisted shape for the dispute list/queue. Carries the
 * buyer's display name + MASKED phone only (precedent: reservation.ts venue
 * shape); the server derives `code` and the decision deadline so the admin app
 * never recomputes domain rules.
 */
export const disputeQueueItemSchema = z.object({
  id: z.uuid(),
  reservationId: z.uuid(),
  /** Short human reference (`SP-XXXX`), server-derived from the UUID tail. */
  code: z.string(),
  venue: z.object({ id: z.uuid(), name: z.string(), address: z.string() }),
  buyerName: z.string(),
  buyerPhoneMasked: z.string(),
  /** `reservations.date` as stored (YYYY-MM-DD). */
  reservationDate: z.string(),
  windowStartUtc: z.date(),
  windowEndUtc: z.date(),
  /** disputeDeadline(noShowMarkedAt) — null when no-show instant is missing. */
  decisionDeadlineUtc: z.date().nullable(),
  openedAt: z.date(),
  status: z.enum(DISPUTE_STATUSES),
});
export type DisputeQueueItem = z.infer<typeof disputeQueueItemSchema>;

/** GET /admin/disputes envelope — a page of items plus the pill/badge counts. */
export const disputeQueueResponseSchema = z.object({
  items: z.array(disputeQueueItemSchema),
  /** Rows matching the active filter (drives pagination). */
  total: z.number().int(),
  /** ALL open disputes (nav badge + „Otvoreni N" pill). */
  openCount: z.number().int(),
  /** All disputes incl. resolved („Svi N" pill). */
  allCount: z.number().int(),
  /** Open disputes past the 24h decision deadline („N prekoračen rok"). */
  overdueCount: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type DisputeQueueResponse = z.infer<typeof disputeQueueResponseSchema>;

/**
 * Admin detail view for a single dispute — includes internal fields the admin
 * needs to make a resolution decision, plus a SuF (summary of facts) block that
 * collects the relevant reservation context inline.
 * Photo keys are never exposed here; the API presigns download URLs for the
 * admin session and sends them as `receiptPhotoUrl`/`bagPhotoUrl` instead — a
 * presign hiccup degrades to null (never a 500). Buyer PII is whitelisted:
 * display name + masked phone only, never the raw phone/email/buyerId.
 */
export const adminDisputeDetailSchema = z.object({
  id: z.uuid(),
  reservationId: z.uuid(),
  /** Short human reference (`SP-XXXX`), server-derived from the UUID tail. */
  code: z.string(),
  status: z.enum(DISPUTE_STATUSES),
  openedAt: z.date(),
  resolvedBy: z.string().nullable(),
  /** Display name of the resolving admin — null for legacy/auto resolutions. */
  resolvedByName: z.string().nullable(),
  resolvedAt: z.date().nullable(),
  /**
   * Decision override / storno — null while never overridden.
   * Whitelisted: date + prior status + reason only, never the admin id
   * (parity with the resolvedBy handling — the UI shows date + reason).
   */
  override: z
    .object({
      overriddenAt: z.date(),
      statusBeforeOverride: z.enum(DISPUTE_STATUSES),
      reason: z.string(),
    })
    .nullable(),
  /** The ADMIN's resolution note. */
  notes: z.string().nullable(),
  /** The buyer's own „šta se desilo" text from the report form. */
  buyerDescription: z.string().nullable(),
  /** Raw 4-digit pickup code; the FE renders the RZ- prefix. */
  reservationCode: z.string(),
  reservationDate: z.string(),
  /** disputeDeadline(noShowMarkedAt) — null when no-show instant is missing. */
  decisionDeadlineUtc: z.date().nullable(),
  receiptPhotoUrl: z.string().nullable(),
  bagPhotoUrl: z.string().nullable(),
  venue: z.object({
    id: z.uuid(),
    name: z.string(),
    address: z.string(),
    chainName: z.string(),
  }),
  buyer: z.object({
    name: z.string(),
    phoneMasked: z.string(),
    /** buyers.createdAt. */
    memberSince: z.date(),
    /** Strikes not soft-deleted and not expired. */
    activeStrikes: z.number().int(),
    /** The buyer's disputes resolved in the venue's favour. */
    lostDisputes: z.number().int(),
  }),
  billing: z.object({
    /**
     * The amount a buyer-favour correction would book NOW (integer
     * minor units) — the chain's pricing for the resolution period × the
     * offer's snapshot price (FIXED amount or PERCENT of the price). Same
     * computation the booking uses, so preview == booked item. A trial is
     * signalled by `waived`, never by a 0 here.
     */
    bagFee: z.number().int(),
    /** billingPeriodOf(now) — the invoice a correction would land on. */
    period: z.string(),
    /** True while the venue is in trial — a correction booked now is silenced. */
    waived: z.boolean(),
  }),
  venueHistory: z.object({
    noShowRate30d: z.number().nullable(),
    /** The domain red-flag rule (strictly above 25%) applied to `noShowRate30d`. */
    noShowFlagged: z.boolean(),
    soldTotal30d: z.number().int(),
    noShowCount30d: z.number().int(),
    disputesOpen: z.number().int(),
    /** PROVEN false no-shows (auto + admin buyer-favour) — matches Pregled. */
    disputesProvenFalse: z.number().int(),
    /** Proven false no-shows after which the contract can be terminated. */
    terminationThreshold: z.number().int(),
    reliabilityScore: z.number().nullable(),
  }),
  /** Summary of facts pulled from the reservation + venue for the admin reviewer. */
  suf: z.object({
    pib: z.string(),
    windowStartUtc: z.date(),
    windowEndUtc: z.date(),
    price: z.number().int(),
    fiscalArticleName: z.string().nullable(),
  }),
});
export type AdminDisputeDetail = z.infer<typeof adminDisputeDetailSchema>;

/** Request body when an admin resolves a dispute (via RESOLVE_BUYER or RESOLVE_VENUE). */
export const disputeResolveRequestSchema = z.object({
  notes: z.string().max(2000).optional(),
});
export type DisputeResolveRequest = z.infer<typeof disputeResolveRequestSchema>;

/**
 * PATCH /admin/disputes/:id/override — reverse an already resolved dispute
 * (storno). Works in both directions, also on AUTO_RESOLVED_BUYER,
 * at most once per dispute. The reason is MANDATORY: an override rewrites a
 * decision, so the audit trail must always say why.
 */
export const disputeOverrideRequestSchema = z.object({
  to: z.enum(['BUYER', 'VENUE']),
  reason: z.string().min(5).max(2000),
});
export type DisputeOverrideRequest = z.infer<typeof disputeOverrideRequestSchema>;

/**
 * Response after an admin resolves a dispute — whitelisted to what the admin
 * panel needs to refresh the UI. Internal photo keys, notes etc. are excluded;
 * the full detail is re-fetched via the detail endpoint.
 */
export const adminDisputeResponseSchema = z.object({
  id: z.uuid(),
  status: z.enum(DISPUTE_STATUSES),
  resolvedBy: z.string().nullable(),
  resolvedAt: z.date().nullable(),
  reservationStatus: z.enum(RESERVATION_STATUSES),
});
export type AdminDisputeResponse = z.infer<typeof adminDisputeResponseSchema>;
