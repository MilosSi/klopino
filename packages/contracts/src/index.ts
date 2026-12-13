// @so/contracts — Zod schemas + inferred TS types for every API boundary,
// shared by api and web. Derived from the Drizzle schema (@so/db/schema) via
// drizzle-zod; ORM rows never cross here — DTOs whitelist fields.

// Status/role/reason enums come from the domain (single source); re-exported so
// FE/BE use the same values without importing @so/domain directly.
export {
  BAG_CATEGORIES,
  VENUE_TYPES,
  VENUE_STATUSES,
  CHAIN_STATUSES,
  STAFF_ROLES,
  BUYER_STATUSES,
  DAILY_OFFER_STATUSES,
  PUBLISH_MODES,
  RESERVATION_STATUSES,
  COLLECTED_VIA,
  RESERVATION_EVENT_ACTORS,
  STRIKE_REASONS,
  DISPUTE_STATUSES,
  BILLING_ITEM_TYPES,
  INVOICE_STATUSES,
  FEE_MODELS,
  LOCALES,
  VENUE_CANCEL_REASONS,
  VENUE_PERFORMANCE_STATUSES,
  PERFORMANCE_ALERT_KINDS,
  PERFORMANCE_ALERT_SEVERITIES,
  belgradeDateISO,
  cancelReasonRequiresNote,
  type BagCategory,
  type VenueType,
  type VenueStatus,
  type ChainStatus,
  type StaffRole,
  type BuyerStatus,
  type DailyOfferStatus,
  type PublishMode,
  type ReservationStatus,
  type CollectedVia,
  type ReservationEventActor,
  type StrikeReason,
  type DisputeStatus,
  type BillingItemType,
  type InvoiceStatus,
  type FeeModel,
  type Locale,
  type VenueCancelReason,
  type VenuePerformanceStatus,
  type PerformanceAlertKind,
  type PerformanceAlertSeverity,
} from '@so/domain';

export * from './chain';
export * from './venue';
export * from './user';
export * from './bag-category';
export * from './offer-template';
export * from './daily-offer';
export * from './buyer-offer';
export * from './reservation';
export * from './auth';
export * from './buyer-auth';
export * from './password-reset';
export * from './invoice';
export * from './upload';
export * from './dispute';
export * from './admin-dispute';
export * from './admin-metrics';
export * from './admin-venue';
export * from './admin-buyer';
export * from './partner-lead';
export * from './admin-staff';
export * from './health';
export * from './overview';
export * from './chain-performance';
export * from './venue-note';
export * from './push';
export * from './rating';
export * from './priority-token';
export * from './account-email';
