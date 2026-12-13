import { ApiError } from './api-client';

/** Known venue error codes that have a dedicated i18n message. */
const KNOWN_CODES = new Set([
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_RESET_INVALID',
  'RESERVATION_INVALID_TRANSITION',
  'RESERVATION_DEADLINE_PASSED',
  'RESERVATION_OUTSIDE_COLLECTION_WINDOW',
  'OFFER_TEMPLATE_EXISTS',
  'DAILY_OFFER_ALREADY_PUBLISHED',
  'DAILY_OFFER_WINDOW_PASSED',
  'DAILY_OFFER_NO_TEMPLATE',
  'DAILY_OFFER_BELOW_COMMITTED',
  'DAILY_OFFER_VENUE_PAUSED',
  'DAILY_OFFER_BAG_CATEGORY_NOT_IN_TEMPLATE',
  'BAG_PRICE_OUT_OF_RANGE',
  'VENUE_NOT_SERVING',
  'ROLE_NOT_ASSIGNABLE',
  'ROLE_SELF_MANAGEMENT',
  'NOTE_DATE_IN_PAST',
  'NOTE_FORBIDDEN',
  'ONBOARDING_EMAIL_TAKEN',
  'ONBOARDING_EMAIL_TAKEN_IN_CHAIN',
  'ONBOARDING_PIB_TAKEN',
  'STORAGE_CONTENT_TYPE_NOT_ALLOWED',
  'STORAGE_FILE_TOO_LARGE',
  'STORAGE_DIMENSIONS_INVALID',
  'STORAGE_NOT_AN_IMAGE',
  'UPLOAD_FAILED',
]);

/**
 * Resolve an unknown error into a `venue:errors.*` i18n key. Unrecognised
 * errors collapse to a generic message — raw API strings never reach the UI.
 */
export function errorMessageKey(error: unknown): string {
  if (error instanceof ApiError && KNOWN_CODES.has(error.code)) {
    return `errors.${error.code}`;
  }
  return 'errors.unknown';
}
