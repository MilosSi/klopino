import { cancelReasonRequiresNote, type VenueCancelReason } from '@so/contracts';

/** Web-side note bound, mirroring the contracts schema (z.string().max(500)). */
export const NOTE_MAX = 500;

export interface CancelReasonDraft {
  readonly reason: VenueCancelReason;
  readonly note: string;
}

export interface CancelReasonRequest {
  readonly reason: VenueCancelReason;
  readonly note?: string;
}

/** Mirrors the API's refine: a note is required (1–500 trimmed chars) exactly when `cancelReasonRequiresNote`. */
export function isCancelDraftValid(draft: CancelReasonDraft): boolean {
  if (!cancelReasonRequiresNote(draft.reason)) return true;
  const trimmed = draft.note.trim();
  return trimmed.length >= 1 && trimmed.length <= NOTE_MAX;
}

/**
 * Draft → wire request. The note is sent only for reasons that need one, and
 * only trimmed — an empty string is never sent in place of an omitted field.
 */
export function buildCancelRequest(draft: CancelReasonDraft): CancelReasonRequest {
  if (!cancelReasonRequiresNote(draft.reason)) return { reason: draft.reason };
  return { reason: draft.reason, note: draft.note.trim() };
}
