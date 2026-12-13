import {
  DeadlinePassedError,
  InvalidTransitionError,
  OutsideCollectionWindowError,
} from '@so/domain';
import { describe, expect, it } from 'vitest';
import { AdminChainError } from '../admin/admin-chain.errors';
import { DisputeAdminError } from '../admin/admin-dispute.errors';
import { InvoiceAdminError } from '../admin/admin-invoice.errors';
import { OnboardingConflictError } from '../admin/chain-onboarding.errors';
import { AuthError, type AuthReason } from '../auth/errors';
import { InvoicePdfError } from '../billing/invoice-pdf.errors';
import { DisputeError } from '../dispute/dispute.errors';
import { PriorityTokenError } from '../priority-token/priority-token.errors';
import { RatingError } from '../rating/rating.errors';
import {
  StorageError,
  type StorageErrorReason,
} from '../infra/storage/storage.types';
import { VenueNoteError } from '../note/note.errors';
import { OfferPublishError } from '../offer/offer-publish.errors';
import { ReservationCreateError } from '../reservation/errors';
import { RoleAssignError } from '../staff/role-assign.errors';
import {
  OfferTemplateConflictError,
  OfferTemplateRangeError,
} from '../venue/offer-template.errors';
import { PartnerLeadMailError } from '../partner-lead/partner-lead.errors';
import { VenueLifecycleError } from '../venue/venue-lifecycle.errors';
import { domainErrorResponse } from './domain-exception.filter';

describe('domainErrorResponse', () => {
  it('maps RESERVE creation failures to stable codes + statuses', () => {
    expect(domainErrorResponse(new ReservationCreateError('SOLD_OUT'))).toEqual(
      {
        status: 409,
        code: 'RESERVATION_SOLD_OUT',
      },
    );
    expect(
      domainErrorResponse(new ReservationCreateError('BUYER_BANNED')),
    ).toEqual({
      status: 403,
      code: 'RESERVATION_BUYER_BANNED',
    });
    expect(
      domainErrorResponse(new ReservationCreateError('DAILY_LIMIT_REACHED')),
    ).toEqual({
      status: 409,
      code: 'RESERVATION_DAILY_LIMIT_REACHED',
    });
    expect(
      domainErrorResponse(new ReservationCreateError('OFFER_UNAVAILABLE')),
    ).toEqual({
      status: 409,
      code: 'RESERVATION_OFFER_UNAVAILABLE',
    });
    // truly internal — never a 4xx
    expect(
      domainErrorResponse(new ReservationCreateError('CODE_GENERATION_FAILED')),
    ).toEqual({
      status: 500,
      code: 'RESERVATION_CODE_GENERATION_FAILED',
    });
  });

  it('maps state-machine errors to 409 with their stable code', () => {
    expect(
      domainErrorResponse(new InvalidTransitionError('RESERVED', 'CANCEL')),
    ).toEqual({
      status: 409,
      code: 'RESERVATION_INVALID_TRANSITION',
    });
    expect(domainErrorResponse(new DeadlinePassedError('no-show'))).toEqual({
      status: 409,
      code: 'RESERVATION_DEADLINE_PASSED',
    });
    expect(
      domainErrorResponse(
        new OutsideCollectionWindowError('after', 'VENUE_CONFIRM'),
      ),
    ).toEqual({
      status: 409,
      code: 'RESERVATION_OUTSIDE_COLLECTION_WINDOW',
    });
  });

  it('maps StorageError reasons to stable status + code', () => {
    const cases: Array<[StorageErrorReason, number]> = [
      ['CONTENT_TYPE_NOT_ALLOWED', 415],
      ['FILE_TOO_LARGE', 413],
      ['FILE_EMPTY', 422],
      ['DIMENSIONS_INVALID', 422],
      ['NOT_AN_IMAGE', 422],
      ['OBJECT_MISSING', 422],
      ['KEY_NOT_ALLOWED', 403],
      ['INVALID_OWNER', 400],
      ['PRESIGN_FAILED', 500],
    ];
    for (const [reason, status] of cases) {
      expect(domainErrorResponse(new StorageError(reason))).toEqual({
        status,
        code: `STORAGE_${reason}`,
      });
    }
  });

  it('maps DisputeError reasons', () => {
    for (const [reason, status] of [
      ['DEADLINE_PASSED', 409],
      ['RECEIPT_REQUIRED', 422],
      ['KEY_NOT_OWNED', 403],
    ] as const) {
      expect(domainErrorResponse(new DisputeError(reason))).toEqual({
        status,
        code: `DISPUTE_${reason}`,
      });
    }
  });

  it('maps RatingError reasons to 409 (state conflicts)', () => {
    for (const reason of ['NOT_COLLECTED', 'CLOSED', 'EXISTS'] as const) {
      expect(domainErrorResponse(new RatingError(reason))).toEqual({
        status: 409,
        code: `RATING_${reason}`,
      });
    }
  });

  it('maps PriorityTokenError UNAVAILABLE to 409', () => {
    expect(domainErrorResponse(new PriorityTokenError('UNAVAILABLE'))).toEqual({
      status: 409,
      code: 'PRIORITY_TOKEN_UNAVAILABLE',
    });
  });

  it('maps AdminChainError OWNER_ALREADY_ACTIVE to 409', () => {
    expect(
      domainErrorResponse(new AdminChainError('OWNER_ALREADY_ACTIVE')),
    ).toEqual({
      status: 409,
      code: 'OWNER_ALREADY_ACTIVE',
    });
  });

  it('maps InvoiceAdminError reasons to 409 with stable codes', () => {
    for (const reason of ['TOTAL_MISMATCH', 'NOT_DRAFT'] as const) {
      expect(domainErrorResponse(new InvoiceAdminError(reason))).toEqual({
        status: 409,
        code: `INVOICE_${reason}`,
      });
    }
  });

  it('maps InvoicePdfError reasons to 409 with stable codes', () => {
    for (const reason of ['NOT_ISSUED', 'ISSUER_NOT_CONFIGURED'] as const) {
      expect(domainErrorResponse(new InvoicePdfError(reason))).toEqual({
        status: 409,
        code: `INVOICE_${reason}`,
      });
    }
  });

  it('maps DisputeAdminError NOT_OPEN to 409 DISPUTE_NOT_OPEN', () => {
    expect(domainErrorResponse(new DisputeAdminError('NOT_OPEN'))).toEqual({
      status: 409,
      code: 'DISPUTE_NOT_OPEN',
    });
  });

  it('maps the dispute-override DisputeAdminError reasons to 409 with stable codes', () => {
    for (const reason of [
      'NOT_RESOLVED',
      'ALREADY_OVERRIDDEN',
      'OVERRIDE_SAME_OUTCOME',
    ] as const) {
      expect(domainErrorResponse(new DisputeAdminError(reason))).toEqual({
        status: 409,
        code: `DISPUTE_${reason}`,
      });
    }
  });

  it('maps VenueLifecycleError reasons to 409 with stable codes', () => {
    const cases = [
      ['NOT_SUSPENDED', 'VENUE_NOT_SUSPENDED'],
      ['TERMINATED', 'VENUE_TERMINATED'],
      ['VENUE_NOT_SERVING', 'VENUE_NOT_SERVING'],
    ] as const;
    for (const [reason, code] of cases) {
      expect(domainErrorResponse(new VenueLifecycleError(reason))).toEqual({
        status: 409,
        code,
      });
    }
  });

  it('maps RoleAssignError to 403 ROLE_NOT_ASSIGNABLE (anti-escalation)', () => {
    expect(domainErrorResponse(new RoleAssignError())).toEqual({
      status: 403,
      code: 'ROLE_NOT_ASSIGNABLE',
    });
  });

  it('maps self-management refusal to 403 ROLE_SELF_MANAGEMENT', () => {
    expect(domainErrorResponse(new RoleAssignError('SELF_MANAGEMENT'))).toEqual(
      {
        status: 403,
        code: 'ROLE_SELF_MANAGEMENT',
      },
    );
  });

  it('maps VenueNoteError reasons: DATE_IN_PAST 400, FORBIDDEN 403', () => {
    expect(domainErrorResponse(new VenueNoteError('DATE_IN_PAST'))).toEqual({
      status: 400,
      code: 'NOTE_DATE_IN_PAST',
    });
    expect(domainErrorResponse(new VenueNoteError('FORBIDDEN'))).toEqual({
      status: 403,
      code: 'NOTE_FORBIDDEN',
    });
  });

  it('maps OnboardingConflictError reasons to 409 with stable codes', () => {
    for (const reason of [
      'PIB_TAKEN',
      'EMAIL_TAKEN',
      'EMAIL_TAKEN_IN_CHAIN',
    ] as const) {
      expect(domainErrorResponse(new OnboardingConflictError(reason))).toEqual({
        status: 409,
        code: `ONBOARDING_${reason}`,
      });
    }
  });

  it('maps OfferPublishError reasons to 409 with stable codes', () => {
    for (const reason of [
      'ALREADY_PUBLISHED',
      'WINDOW_PASSED',
      'NO_TEMPLATE',
      'BELOW_COMMITTED',
      'VENUE_PAUSED',
      'BAG_CATEGORY_NOT_IN_TEMPLATE',
      'CANCEL_REASON_REQUIRED',
    ] as const) {
      expect(domainErrorResponse(new OfferPublishError(reason))).toEqual({
        status: 409,
        code: `DAILY_OFFER_${reason}`,
      });
    }
  });

  it('maps OfferTemplateConflictError to 409 OFFER_TEMPLATE_EXISTS', () => {
    expect(domainErrorResponse(new OfferTemplateConflictError())).toEqual({
      status: 409,
      code: 'OFFER_TEMPLATE_EXISTS',
    });
  });

  it('maps OfferTemplateRangeError to 422 BAG_PRICE_OUT_OF_RANGE', () => {
    expect(domainErrorResponse(new OfferTemplateRangeError())).toEqual({
      status: 422,
      code: 'BAG_PRICE_OUT_OF_RANGE',
    });
  });

  it("maps PartnerLeadMailError to 500 PARTNER_LEAD_MAIL_FAILED (mailer outage, never the visitor's fault)", () => {
    expect(domainErrorResponse(new PartnerLeadMailError())).toEqual({
      status: 500,
      code: 'PARTNER_LEAD_MAIL_FAILED',
    });
    // The cause is for server-side logs only — never surfaced in the mapping.
    expect(
      domainErrorResponse(
        new PartnerLeadMailError({ cause: new Error('smtp down') }),
      ),
    ).toEqual({ status: 500, code: 'PARTNER_LEAD_MAIL_FAILED' });
  });

  it('returns null for non-domain errors (let the default handler 500 it)', () => {
    expect(domainErrorResponse(new Error('boom'))).toBeNull();
    expect(domainErrorResponse('nope')).toBeNull();
  });

  it('maps AuthError reasons to stable status + code', () => {
    const cases: Array<[AuthReason, number]> = [
      ['UNAUTHENTICATED', 401],
      ['INVALID_CREDENTIALS', 401],
      ['FORBIDDEN', 403],
      ['RATE_LIMITED', 429],
      // Account recovery: one opaque code for missing/expired/consumed so
      // a redeem attempt never reveals which token state failed.
      ['RESET_INVALID', 400],
    ];
    for (const [reason, status] of cases) {
      expect(domainErrorResponse(new AuthError(reason))).toEqual({
        status,
        code: `AUTH_${reason}`,
      });
    }
  });
});
