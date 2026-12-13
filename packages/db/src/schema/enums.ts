import {
  AUDIT_ACTIONS,
  BAG_CATEGORIES,
  BILLING_ITEM_TYPES,
  BUYER_STATUSES,
  BUYER_TOKEN_PURPOSES,
  CHAIN_STATUSES,
  COLLECTED_VIA,
  DAILY_OFFER_STATUSES,
  DISPUTE_STATUSES,
  FEE_MODELS,
  INVOICE_STATUSES,
  LOCALES,
  PRIORITY_TOKEN_SOURCES,
  PUBLISH_MODES,
  REFRESH_SUBJECT_KINDS,
  RESERVATION_EVENT_ACTORS,
  RESERVATION_STATUSES,
  STAFF_ROLES,
  STRIKE_REASONS,
  TRIAL_START_MODES,
  VENUE_CANCEL_REASONS,
  VENUE_STATUSES,
  VENUE_TYPES,
} from '@so/domain';
import { pgEnum } from 'drizzle-orm/pg-core';

// Postgres enums generated from the @so/domain unions — single source.
export const venueTypeEnum = pgEnum('venue_type', VENUE_TYPES);
export const venueStatusEnum = pgEnum('venue_status', VENUE_STATUSES);
export const chainStatusEnum = pgEnum('chain_status', CHAIN_STATUSES);
export const staffRoleEnum = pgEnum('staff_role', STAFF_ROLES);
export const buyerStatusEnum = pgEnum('buyer_status', BUYER_STATUSES);
export const localeEnum = pgEnum('locale', LOCALES);
export const dailyOfferStatusEnum = pgEnum('daily_offer_status', DAILY_OFFER_STATUSES);
export const publishModeEnum = pgEnum('publish_mode', PUBLISH_MODES);
export const reservationStatusEnum = pgEnum('reservation_status', RESERVATION_STATUSES);
export const collectedViaEnum = pgEnum('collected_via', COLLECTED_VIA);
export const reservationEventActorEnum = pgEnum(
  'reservation_event_actor',
  RESERVATION_EVENT_ACTORS,
);
export const strikeReasonEnum = pgEnum('strike_reason', STRIKE_REASONS);
export const venueCancelReasonEnum = pgEnum('venue_cancel_reason', VENUE_CANCEL_REASONS);
export const disputeStatusEnum = pgEnum('dispute_status', DISPUTE_STATUSES);
export const billingItemTypeEnum = pgEnum('billing_item_type', BILLING_ITEM_TYPES);
export const invoiceStatusEnum = pgEnum('invoice_status', INVOICE_STATUSES);
export const refreshSubjectKindEnum = pgEnum('refresh_subject_kind', REFRESH_SUBJECT_KINDS);
export const buyerTokenPurposeEnum = pgEnum('buyer_token_purpose', BUYER_TOKEN_PURPOSES);
export const auditActionEnum = pgEnum('audit_action', AUDIT_ACTIONS);
export const priorityTokenSourceEnum = pgEnum('priority_token_source', PRIORITY_TOKEN_SOURCES);
export const bagCategoryEnum = pgEnum('bag_category', BAG_CATEGORIES);
export const trialStartModeEnum = pgEnum('trial_start_mode', TRIAL_START_MODES);

// Per-chain bag-fee model (FIXED amount | PERCENT of the offer price).
export const feeModelEnum = pgEnum('fee_model', FEE_MODELS);
