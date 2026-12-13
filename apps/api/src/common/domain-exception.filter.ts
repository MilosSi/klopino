import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
} from '@nestjs/common';
import {
  DeadlinePassedError,
  InvalidTransitionError,
  OutsideCollectionWindowError,
} from '@so/domain';
import {
  DisputeAdminError,
  type DisputeAdminReason,
} from '../admin/admin-dispute.errors';
import { AdminChainError } from '../admin/admin-chain.errors';
import { AdminStaffError } from '../admin/admin-staff.errors';
import { InvoiceAdminError } from '../admin/admin-invoice.errors';
import { InvoicePdfError } from '../billing/invoice-pdf.errors';
import { OnboardingConflictError } from '../admin/chain-onboarding.errors';
import { AuthError, type AuthReason } from '../auth/errors';
import { PartnerLeadMailError } from '../partner-lead/partner-lead.errors';
import { DisputeError, type DisputeReason } from '../dispute/dispute.errors';
import {
  StorageError,
  type StorageErrorReason,
} from '../infra/storage/storage.types';
import {
  ReservationCreateError,
  type ReservationCreateReason,
} from '../reservation/errors';
import { OfferPublishError } from '../offer/offer-publish.errors';
import { PriorityTokenError } from '../priority-token/priority-token.errors';
import { RatingError } from '../rating/rating.errors';
import { VenueNoteError, type VenueNoteErrorReason } from '../note/note.errors';
import { RoleAssignError } from '../staff/role-assign.errors';
import {
  OfferTemplateConflictError,
  OfferTemplateRangeError,
} from '../venue/offer-template.errors';
import {
  VenueLifecycleError,
  type VenueLifecycleReason,
} from '../venue/venue-lifecycle.errors';

const AUTH_STATUS: Record<AuthReason, number> = {
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  RATE_LIMITED: 429,
  RESET_INVALID: 400,
  // Duplicate email at registration is a uniqueness conflict (409); a bad
  // verification token is an opaque bad request (400).
  EMAIL_TAKEN: 409,
  VERIFICATION_INVALID: 400,
};

// HTTP status per RESERVE-creation reason. SOLD_OUT / limit / unavailable are
// conflicts with current state (409); a ban is a forbidden action (403);
// CODE_GENERATION_FAILED is a genuine internal failure (500), never a 4xx.
const CREATE_STATUS: Record<ReservationCreateReason, number> = {
  SOLD_OUT: 409,
  OFFER_UNAVAILABLE: 409,
  BUYER_BANNED: 403,
  // Reserving without a confirmed email is a forbidden action for that account
  // (not a state conflict) — 403, translated client-side to a "confirm email" cue.
  EMAIL_UNVERIFIED: 403,
  DAILY_LIMIT_REACHED: 409,
  CODE_GENERATION_FAILED: 500,
};

// Upload validation failures the client caused are 4xx; a presign/transport
// failure is a genuine internal error (500).
const STORAGE_STATUS: Record<StorageErrorReason, number> = {
  CONTENT_TYPE_NOT_ALLOWED: 415,
  FILE_TOO_LARGE: 413,
  FILE_EMPTY: 422,
  DIMENSIONS_INVALID: 422,
  NOT_AN_IMAGE: 422,
  OBJECT_MISSING: 422,
  // A key outside the caller's namespace is a forbidden reach for another
  // tenant's object (the IDOR alarm) — 403, never touching that object.
  KEY_NOT_ALLOWED: 403,
  // A malformed owner is a bad request (the owner is derived from the session,
  // so this only fires on a programming error / tampering attempt).
  INVALID_OWNER: 400,
  PRESIGN_FAILED: 500,
};

// Dispute-open failures: state/deadline/uniqueness conflicts are 409; a missing
// mandatory receipt is an unprocessable request (422).
const DISPUTE_STATUS: Record<DisputeReason, number> = {
  DEADLINE_PASSED: 409,
  WRONG_STATE: 409,
  ALREADY_OPEN: 409,
  RECEIPT_REQUIRED: 422,
  // A buyer supplying a key that isn't under their own dispute namespace is a
  // forbidden cross-tenant reach (closes a read oracle) — 403.
  KEY_NOT_OWNED: 403,
};

// Admin dispute resolution: resolving a dispute that is no longer OPEN, or
// overriding one that is still OPEN / already overridden / in the requested
// outcome already, are all state conflicts (409). Past-deadline is handled by
// DeadlinePassedError above.
const DISPUTE_ADMIN_STATUS: Record<DisputeAdminReason, number> = {
  NOT_OPEN: 409,
  NOT_RESOLVED: 409,
  ALREADY_OVERRIDDEN: 409,
  OVERRIDE_SAME_OUTCOME: 409,
};

// Venue lifecycle + serve-gate: reactivating a non-suspended venue,
// acting on a terminated one, or reserving from a non-serving venue are all
// state conflicts (409).
const VENUE_LIFECYCLE_STATUS: Record<VenueLifecycleReason, number> = {
  NOT_SUSPENDED: 409,
  TERMINATED: 409,
  VENUE_NOT_SERVING: 409,
};

// 400 for a past date (bad input), 403 for a non-author touching a note they
// can SEE (existence is not hidden inside the actor's own scope).
const VENUE_NOTE_STATUS: Record<VenueNoteErrorReason, number> = {
  DATE_IN_PAST: 400,
  FORBIDDEN: 403,
};

/**
 * Pure mapping from a domain error to an HTTP status + stable, translatable code
 * (functional core — unit-tested). Returns null for anything that isn't a known
 * domain error, so the framework's default handler turns it into a 500 without
 * us leaking a message or stack.
 */
export function domainErrorResponse(
  error: unknown,
): { status: number; code: string } | null {
  if (error instanceof AuthError) {
    return { status: AUTH_STATUS[error.reason], code: error.code };
  }
  if (error instanceof ReservationCreateError) {
    return { status: CREATE_STATUS[error.reason], code: error.code };
  }
  if (error instanceof StorageError) {
    return { status: STORAGE_STATUS[error.reason], code: error.code };
  }
  if (error instanceof InvalidTransitionError) {
    return { status: 409, code: error.code };
  }
  if (error instanceof DeadlinePassedError) {
    return { status: 409, code: error.code };
  }
  if (error instanceof OutsideCollectionWindowError) {
    return { status: 409, code: error.code };
  }
  if (error instanceof DisputeError) {
    return { status: DISPUTE_STATUS[error.reason], code: error.code };
  }
  if (error instanceof DisputeAdminError) {
    return { status: DISPUTE_ADMIN_STATUS[error.reason], code: error.code };
  }
  if (error instanceof VenueLifecycleError) {
    return { status: VENUE_LIFECYCLE_STATUS[error.reason], code: error.code };
  }
  if (error instanceof RoleAssignError) {
    // Anti-escalation refusal — a forbidden action by an authenticated
    // actor, so 403 (not 404: the actor's own identity is not hidden here).
    return { status: 403, code: error.code };
  }
  if (error instanceof VenueNoteError) {
    return { status: VENUE_NOTE_STATUS[error.reason], code: error.code };
  }
  if (error instanceof OnboardingConflictError) {
    // Duplicate PIB/email at chain onboarding — a uniqueness conflict.
    return { status: 409, code: error.code };
  }
  if (error instanceof AdminChainError) {
    // Re-inviting an already-active owner — a state conflict (409).
    return { status: 409, code: error.code };
  }
  if (error instanceof AdminStaffError) {
    // Re-inviting an active admin / self-offboard — state conflicts (409).
    return { status: 409, code: error.code };
  }
  if (error instanceof InvoiceAdminError) {
    // Issue-guard mismatch / recompute on a non-DRAFT — state conflicts (409).
    return { status: 409, code: error.code };
  }
  if (error instanceof InvoicePdfError) {
    // PDF of a DRAFT / issuer config incomplete — state conflicts (409).
    return { status: 409, code: error.code };
  }
  if (error instanceof OfferTemplateConflictError) {
    // A live template already exists for the chain/venue — PATCH or DELETE it.
    return { status: 409, code: error.code };
  }
  if (error instanceof OfferTemplateRangeError) {
    // A line price outside its category's platform range — the input
    // is well-formed but semantically unprocessable, same stance as
    // FILE_EMPTY/RECEIPT_REQUIRED (422).
    return { status: 422, code: error.code };
  }
  if (error instanceof OfferPublishError) {
    // Ad-hoc "objavi danas" refused: already live, window over, or no template.
    return { status: 409, code: error.code };
  }
  if (error instanceof RatingError) {
    // Not collected / window closed / already rated — all state conflicts.
    return { status: 409, code: error.code };
  }
  if (error instanceof PriorityTokenError) {
    // Consumed or expired — a state conflict on an otherwise-own token.
    return { status: 409, code: error.code };
  }
  if (error instanceof PartnerLeadMailError) {
    // Mailer failure on the public lead form — a genuine internal error, not
    // a bad request; the visitor's input was fine.
    return { status: 500, code: error.code };
  }
  return null;
}

interface MinimalResponse {
  status(code: number): { json(body: unknown): unknown };
}

/**
 * Imperative shell: turn a domain error into a stable JSON body
 * `{ statusCode, code, requestId }` — no message, no stack ever reaches the
 * client; the frontends translate `code` via i18n and the `requestId` ties a
 * user report to the exact log lines.
 */
@Catch(
  AuthError,
  ReservationCreateError,
  StorageError,
  InvalidTransitionError,
  DeadlinePassedError,
  OutsideCollectionWindowError,
  DisputeError,
  DisputeAdminError,
  VenueLifecycleError,
  RoleAssignError,
  VenueNoteError,
  OnboardingConflictError,
  AdminChainError,
  AdminStaffError,
  InvoiceAdminError,
  InvoicePdfError,
  OfferTemplateConflictError,
  OfferTemplateRangeError,
  OfferPublishError,
  RatingError,
  PriorityTokenError,
  PartnerLeadMailError,
)
export class DomainExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const mapped = domainErrorResponse(error);
    if (!mapped) {
      // @Catch only routes the known domain errors here; rethrow defensively.
      throw error;
    }
    const http = host.switchToHttp();
    const res = http.getResponse<MinimalResponse>();
    const req = http.getRequest<{ id?: string }>();
    res.status(mapped.status).json({
      statusCode: mapped.status,
      code: mapped.code,
      requestId: req.id,
    });
  }
}
