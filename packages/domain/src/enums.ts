// All status/role/reason unions for the data model. Single source: used by
// @so/db for pgEnum columns and re-exported by @so/contracts for FE/BE.

// TERMINATED: final — terminating a chain also
// terminates every one of its non-terminated venues in the same transaction.
export const CHAIN_STATUSES = ['ACTIVE', 'SUSPENDED', 'TERMINATED'] as const;
export type ChainStatus = (typeof CHAIN_STATUSES)[number];

// The platform bag-category ladder. Fixed — venues pick a category and a
// price INSIDE its configured range (bag_category_limits); they never invent
// their own tiers (free-form tiers are the menu trap).
export const BAG_CATEGORIES = ['STANDARD', 'PREMIUM', 'GURMAN'] as const;
export type BagCategory = (typeof BAG_CATEGORIES)[number];

// Staff roles. ADMIN is platform-scoped (no chain); minted only by another ADMIN.
// CHAIN_OWNER is chain-scoped (carried on the user, no venue assignment);
// VENUE_OWNER/VENUE_STAFF are venue-scoped (carried on user_venues).
export const STAFF_ROLES = ['ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const BUYER_STATUSES = ['ACTIVE', 'BANNED'] as const;
export type BuyerStatus = (typeof BUYER_STATUSES)[number];

/**
 * App/communication languages (sr default). Stored on the buyer at
 * registration so system-initiated mail (e.g. the ban notice) speaks the
 * buyer's app language; request-initiated mail takes it from the DTO.
 */
export const LOCALES = ['sr', 'en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];

export const DAILY_OFFER_STATUSES = ['PUBLISHED', 'CLOSED'] as const;
export type DailyOfferStatus = (typeof DAILY_OFFER_STATUSES)[number];

// Per-template publish mode: AUTO = the hourly cron auto-publishes on
// daysOfWeek at publishTimeLocal; MANUAL = the cron skips it and the venue
// publishes each day by hand ("Objavi ponudu za danas"). Default AUTO.
export const PUBLISH_MODES = ['AUTO', 'MANUAL'] as const;
export type PublishMode = (typeof PUBLISH_MODES)[number];

export const RESERVATION_STATUSES = [
  'RESERVED',
  'CANCELLED_ON_TIME',
  'CANCELLED_LATE',
  // The venue closed the day and could not honour this reservation — buyer's
  // no-fault outcome: no strike, no billing.
  'CANCELLED_BY_VENUE',
  'COLLECTED',
  'AUTO_CLOSED',
  'NO_SHOW',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const COLLECTED_VIA = ['VENUE_CODE', 'BUYER_SWIPE', 'PHONE_LOOKUP', 'ADMIN'] as const;
export type CollectedVia = (typeof COLLECTED_VIA)[number];

export const RESERVATION_EVENT_ACTORS = ['BUYER', 'VENUE', 'CRON', 'ADMIN'] as const;
export type ReservationEventActor = (typeof RESERVATION_EVENT_ACTORS)[number];

export const STRIKE_REASONS = ['NO_SHOW', 'LATE_CANCEL', 'PAYMENT_FAIL', 'LOST_DISPUTE'] as const;
export type StrikeReason = (typeof STRIKE_REASONS)[number];

// Mandatory reason a venue attaches when it cancels a reservation (VENUE_CANCEL).
// Feeds the admin-only reliability score (see venue-reliability.ts). OTHER
// additionally carries a free-text note (cancelReasonRequiresNote).
export const VENUE_CANCEL_REASONS = [
  'SOLD_OUT_OFFLINE',
  'VENUE_CLOSED',
  'NO_SURPLUS_TODAY',
  'STAFF_ERROR',
  'OTHER',
] as const;
export type VenueCancelReason = (typeof VENUE_CANCEL_REASONS)[number];

// How a priority token (O13) was earned. LATE_VENUE_CANCEL = the venue
// cancelled past the buyer's own cancel cutoff; DISPUTE_WON = a false no-show
// resolved in the buyer's favor.
export const PRIORITY_TOKEN_SOURCES = ['LATE_VENUE_CANCEL', 'DISPUTE_WON'] as const;
export type PriorityTokenSource = (typeof PRIORITY_TOKEN_SOURCES)[number];

export const DISPUTE_STATUSES = [
  'OPEN',
  'AUTO_RESOLVED_BUYER',
  'RESOLVED_BUYER',
  'RESOLVED_VENUE',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

// DISPUTE_CORRECTION_REVERSAL: a dispute override in the venue's
// favour cancels a previously booked DISPUTE_CORRECTION with a NEW negative row
// (−bagFee) on the CURRENT open period — issued invoices stay immutable.
export const BILLING_ITEM_TYPES = [
  'BAG_FEE',
  'MONTHLY_FEE',
  'DISPUTE_CORRECTION',
  'DISPUTE_CORRECTION_REVERSAL',
] as const;
export type BillingItemType = (typeof BILLING_ITEM_TYPES)[number];

export const INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'PAID', 'OVERDUE'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

// Refresh-token subject: a staff user or a buyer — both carry sessions.
export const REFRESH_SUBJECT_KINDS = ['USER', 'BUYER'] as const;
export type RefreshSubjectKind = (typeof REFRESH_SUBJECT_KINDS)[number];

// Buyer account-token purpose: one opaque-token table serves both email
// verification and password reset — both need the same single-use, TTL-bound,
// hashed-only lifecycle, distinguished by this purpose.
export const BUYER_TOKEN_PURPOSES = ['EMAIL_VERIFICATION', 'PASSWORD_RESET'] as const;
export type BuyerTokenPurpose = (typeof BUYER_TOKEN_PURPOSES)[number];

// Platform-admin audit actions — the non-reservation admin
// actions recorded in `audit_events` (reservation actions live in
// reservation_events). Single source for the `audit_action` pgEnum.
export const AUDIT_ACTIONS = [
  'DISPUTE_RESOLVE_BUYER',
  'DISPUTE_RESOLVE_VENUE',
  // Decision override / storno — per-direction, mirroring the
  // resolve actions above.
  'DISPUTE_OVERRIDE_BUYER',
  'DISPUTE_OVERRIDE_VENUE',
  'VENUE_SUSPEND',
  'VENUE_REACTIVATE',
  'VENUE_TERMINATE',
  'BUYER_BAN',
  'BUYER_UNBAN',
  'INVOICE_ISSUE',
  'INVOICE_MARK_PAID',
  'CHAIN_CREATE',
  'USER_CREATE',
  // Staff management: profile/assignment edits and offboarding.
  'USER_UPDATE',
  'USER_OFFBOARD',
  // Account removal from the chain (soft-delete) — frees the email for the
  // person's next employer (worker rotation across chains).
  'USER_DELETE',
  // Owner-facing chain settings edit (name/contacts/logo).
  'CHAIN_UPDATE',
  // Venue notes ("Napomene"): owner-authored day-bound notes.
  'NOTE_CREATE',
  'NOTE_UPDATE',
  'NOTE_DELETE',
  // Effective-dated pricing change (payload
  // {old, new, validFromPeriod}), invite-flow onboarding mails and the
  // chain-wide termination (payload {reason, venueIds}).
  'CHAIN_PRICING_CHANGE',
  'CHAIN_INVITE_RESENT',
  'CHAIN_OWNER_RESET_SENT',
  'CHAIN_TERMINATE',
  // Admin sets/clears the chain logo (mirrors the owner-side
  // CHAIN_UPDATE machinery, but on the /admin surface with its own action).
  'CHAIN_LOGO_CHANGE',
  // Admin removes one strike (soft delete — never unbans
  // by itself), and the O5 auto-ban the strike threshold triggers (system
  // actor — actorUserId null).
  'BUYER_STRIKE_REMOVE',
  'BUYER_AUTO_BAN',
  // Admin re-syncs a DRAFT invoice's stored total with
  // the recompute (payload {before, after}); audited only on a real change.
  'INVOICE_RECOMPUTE',
  // A platform-admin invite re-issued by an admin —
  // its own action (not CHAIN_INVITE_RESENT) so the audit trail names the
  // surface precisely; recorded atomically with the token re-issue.
  'ADMIN_INVITE_RESENT',
  // Per-chain trial config edit (payload {old, new}) and a manual
  // per-venue trialEndsAt adjustment (payload {old, new}) — both admin-only.
  'CHAIN_TRIAL_CHANGE',
  'VENUE_TRIAL_ADJUST',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// When a venue's free-trial clock starts. FIRST_PUBLISH = the venue's
// first-ever published offer ("naplata tek kad zaradiš" — onboarding lag never
// eats the trial); ACTIVATION = the moment the venue row goes live. Per-chain
// setting, default FIRST_PUBLISH.
export const TRIAL_START_MODES = ['FIRST_PUBLISH', 'ACTIVATION'] as const;
export type TrialStartMode = (typeof TRIAL_START_MODES)[number];

// Per-chain bag-fee model — exactly one of a FIXED integer amount or a
// PERCENT of the reserved offer's snapshot price (basis points). Default
// for a new chain stays FIXED.
export const FEE_MODELS = ['FIXED', 'PERCENT'] as const;
export type FeeModel = (typeof FEE_MODELS)[number];
