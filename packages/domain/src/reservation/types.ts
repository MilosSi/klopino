import type { CollectedVia, ReservationStatus, StrikeReason, VenueCancelReason } from '../enums';

/** The slice of a reservation the state machine reasons about (pure, no I/O). */
export interface ReservationState {
  readonly status: ReservationStatus;
  readonly windowStartUtc: Date;
  readonly windowEndUtc: Date;
  readonly noShowMarkedAt: Date | null;
  readonly swipeAt: Date | null;
  readonly swipeLat: number | null;
  readonly swipeLng: number | null;
  /** Pickup venue location — used to verify a swipe happened at the venue. */
  readonly venueLat: number;
  readonly venueLng: number;
}

/** Events that drive reservation transitions. */
export type ReservationEvent =
  | { readonly type: 'CANCEL' }
  | { readonly type: 'VENUE_CONFIRM'; readonly via: 'VENUE_CODE' | 'PHONE_LOOKUP' | 'ADMIN' }
  | { readonly type: 'BUYER_SWIPE'; readonly at: Date; readonly lat: number; readonly lng: number }
  | { readonly type: 'VENUE_NO_SHOW' }
  | {
      readonly type: 'VENUE_CANCEL';
      readonly reason: VenueCancelReason;
      readonly note?: string;
    }
  | { readonly type: 'AUTO_CLOSE' }
  | {
      readonly type: 'DISPUTE_AUTO_RESOLVE';
      readonly at: Date;
      readonly lat: number;
      readonly lng: number;
    }
  | { readonly type: 'DISPUTE_RESOLVE_BUYER'; readonly disputeOpenedAt: Date }
  | { readonly type: 'DISPUTE_RESOLVE_VENUE' }
  // Decision override (storno): an admin reverses an already
  // resolved dispute — once per dispute, both directions. No 24h deadline:
  // the filing deadline was honoured at filing time; this is admin discretion.
  | { readonly type: 'DISPUTE_OVERRIDE_BUYER' }
  | { readonly type: 'DISPUTE_OVERRIDE_VENUE' }
  // Admin cancels a live reservation (banning a buyer releases
  // their RESERVED bags back to the pool). The buyer's no-fault on-time-cancel
  // outcome: inventory restored, NO strike, NO token, no billing. No deadline
  // guard — admin discretion.
  | { readonly type: 'ADMIN_CANCEL' };

/** Ambient context for a transition (server time is authoritative). */
export interface Ctx {
  readonly now: Date;
}

/**
 * Side effects a transition requests. The domain decides WHAT must happen; the
 * caller (API/cron) applies them in a single DB transaction. No I/O here.
 */
export type Effect =
  | { readonly type: 'RESTORE_INVENTORY' }
  | { readonly type: 'SET_COLLECTED_VIA'; readonly via: CollectedVia }
  | { readonly type: 'ISSUE_STRIKE'; readonly reason: StrikeReason }
  | { readonly type: 'REMOVE_STRIKE' }
  | { readonly type: 'BILL_BAG_FEE' }
  | { readonly type: 'BILL_DISPUTE_CORRECTION' }
  // Compensating effects of DISPUTE_OVERRIDE_VENUE — each the inverse of a
  // buyer-favour effect. Billing stays append-only: the reversal is a NEW
  // negative row, never a mutation of the correction it cancels out.
  | { readonly type: 'RESTORE_STRIKE' }
  | { readonly type: 'BILL_DISPUTE_CORRECTION_REVERSAL' }
  | { readonly type: 'DECREMENT_COLLECTED_BAGS' }
  | { readonly type: 'REVOKE_PRIORITY_TOKEN' }
  | { readonly type: 'INCREMENT_COLLECTED_BAGS' }
  | { readonly type: 'RECORD_SWIPE'; readonly at: Date; readonly lat: number; readonly lng: number }
  | { readonly type: 'MARK_NO_SHOW_AT'; readonly at: Date }
  | { readonly type: 'PUSH_NO_SHOW_QUESTION' }
  | { readonly type: 'PUSH_VENUE_CANCELLED' }
  | { readonly type: 'RED_FLAG_VENUE' }
  | {
      readonly type: 'SET_CANCELLATION_REASON';
      readonly reason: VenueCancelReason;
      readonly note: string | null;
    };

export interface TransitionResult {
  readonly status: ReservationStatus;
  readonly effects: readonly Effect[];
  /**
   * Set when the event had already been applied. The caller must not write
   * anything — no status update, no event-log row. Absent for every real
   * transition, including decisions that keep the status unchanged.
   */
  readonly replay?: true;
}
