import { assertNever } from '../venue';
import {
  cancelCutoff,
  collectionDeadline,
  disputeDeadline,
  noShowDeadline,
  swipeWindowOpens,
} from './deadlines';
import {
  DeadlinePassedError,
  InvalidTransitionError,
  OutsideCollectionWindowError,
} from './errors';
import { metersBetween } from './geo';
import type { ReservationStatus } from '../enums';
import type { Ctx, Effect, ReservationEvent, ReservationState, TransitionResult } from './types';

/**
 * The event was already applied (double tap, cron rerun, retried request):
 * report the current status as a replay so the caller writes nothing.
 */
function replay(status: ReservationStatus): TransitionResult {
  return { status, effects: [], replay: true };
}

/** A swipe must be within this many metres of the venue to prove presence. */
const AUTO_RESOLVE_RADIUS_M = 150;

/** Effects when a dispute resolves in the buyer's favour (auto or by admin). */
const BUYER_FAVOUR_EFFECTS: readonly Effect[] = [
  { type: 'REMOVE_STRIKE' },
  // Corrective fee, not a plain BAG_FEE: the venue falsely marked no-show, so we
  // reinstate the fee as a DISPUTE_CORRECTION (audit-distinct from normal sales).
  { type: 'BILL_DISPUTE_CORRECTION' },
  { type: 'INCREMENT_COLLECTED_BAGS' },
  { type: 'RED_FLAG_VENUE' },
];

/**
 * The single place a reservation's status changes. Pure: returns the next status
 * + requested side effects; the caller applies them in one DB transaction.
 * Idempotent — re-delivering an event must not corrupt state or double-bill.
 * The `default` is `assertNever`: adding an event without a case fails to compile.
 */
export function transition(
  state: ReservationState,
  event: ReservationEvent,
  ctx: Ctx,
): TransitionResult {
  switch (event.type) {
    case 'CANCEL':
      return cancel(state, ctx);
    case 'VENUE_CONFIRM':
      // Staff present and in control of the bag: no lower bound, only the
      // windowEnd+60min cap (after which auto-close owns it).
      return collect(
        state,
        event.type,
        ctx,
        false,
        { type: 'SET_COLLECTED_VIA', via: event.via },
        [],
      );
    case 'BUYER_SWIPE':
      // A swipe is evidence (GPS+time, can settle a dispute), so it must fall in
      // [windowStart−15min, windowEnd+60min] — not arbitrarily early.
      return collect(
        state,
        event.type,
        ctx,
        true,
        { type: 'SET_COLLECTED_VIA', via: 'BUYER_SWIPE' },
        [{ type: 'RECORD_SWIPE', at: event.at, lat: event.lat, lng: event.lng }],
      );
    case 'VENUE_NO_SHOW':
      return venueNoShow(state, ctx);
    case 'VENUE_CANCEL':
      return venueCancel(state, event, ctx);
    case 'AUTO_CLOSE':
      return autoClose(state);
    case 'DISPUTE_AUTO_RESOLVE':
      return disputeAutoResolve(state, event);
    case 'DISPUTE_RESOLVE_BUYER':
      return disputeResolveBuyer(state, event.disputeOpenedAt);
    case 'DISPUTE_RESOLVE_VENUE':
      return disputeResolveVenue(state);
    case 'DISPUTE_OVERRIDE_BUYER':
      return disputeOverrideBuyer(state);
    case 'DISPUTE_OVERRIDE_VENUE':
      return disputeOverrideVenue(state);
    case 'ADMIN_CANCEL':
      return adminCancel(state);
    default:
      return assertNever(event);
  }
}

/** True if a swipe (point + time) proves presence at the venue within the window. */
export function swipeProvesPresence(
  swipe: { at: Date; lat: number; lng: number },
  state: Pick<ReservationState, 'windowStartUtc' | 'windowEndUtc' | 'venueLat' | 'venueLng'>,
): boolean {
  const swipeMs = swipe.at.getTime();
  if (swipeMs < state.windowStartUtc.getTime() || swipeMs > state.windowEndUtc.getTime()) {
    return false;
  }
  return (
    metersBetween(
      { lat: swipe.lat, lng: swipe.lng },
      { lat: state.venueLat, lng: state.venueLng },
    ) <= AUTO_RESOLVE_RADIUS_M
  );
}

function disputeAutoResolve(
  state: ReservationState,
  event: { at: Date; lat: number; lng: number },
): TransitionResult {
  if (state.status === 'COLLECTED') {
    return replay('COLLECTED');
  }
  if (state.status !== 'NO_SHOW' || !swipeProvesPresence(event, state)) {
    throw new InvalidTransitionError(state.status, 'DISPUTE_AUTO_RESOLVE');
  }
  return {
    status: 'COLLECTED',
    effects: [
      { type: 'RECORD_SWIPE', at: event.at, lat: event.lat, lng: event.lng },
      ...BUYER_FAVOUR_EFFECTS,
    ],
  };
}

function disputeResolveBuyer(state: ReservationState, disputeOpenedAt: Date): TransitionResult {
  if (state.status === 'COLLECTED') {
    return replay('COLLECTED');
  }
  if (state.status !== 'NO_SHOW' || state.noShowMarkedAt === null) {
    throw new InvalidTransitionError(state.status, 'DISPUTE_RESOLVE_BUYER');
  }
  if (disputeOpenedAt.getTime() > disputeDeadline(state.noShowMarkedAt).getTime()) {
    throw new DeadlinePassedError('dispute');
  }
  return { status: 'COLLECTED', effects: BUYER_FAVOUR_EFFECTS };
}

/**
 * Storno to the buyer: the dispute was RESOLVED_VENUE, the admin
 * now reverses it. Same shape as resolveBuyer but WITHOUT the 24h
 * `disputeOpenedAt` deadline — the filing deadline was honoured at filing
 * time; an override is admin discretion.
 */
function disputeOverrideBuyer(state: ReservationState): TransitionResult {
  if (state.status === 'COLLECTED') {
    return replay('COLLECTED');
  }
  if (state.status !== 'NO_SHOW' || state.noShowMarkedAt === null) {
    throw new InvalidTransitionError(state.status, 'DISPUTE_OVERRIDE_BUYER');
  }
  return { status: 'COLLECTED', effects: BUYER_FAVOUR_EFFECTS };
}

/**
 * Storno to the venue: the dispute was (AUTO_)RESOLVED_BUYER,
 * the venue wins after all. Each effect compensates one buyer-favour effect;
 * billing history is never mutated — the reversal is a new negative row.
 * `noShowMarkedAt` must exist: it is the disputed no-show being reinstated.
 */
function disputeOverrideVenue(state: ReservationState): TransitionResult {
  if (state.status === 'NO_SHOW') {
    return replay('NO_SHOW');
  }
  if (state.status !== 'COLLECTED' || state.noShowMarkedAt === null) {
    throw new InvalidTransitionError(state.status, 'DISPUTE_OVERRIDE_VENUE');
  }
  return {
    status: 'NO_SHOW',
    effects: [
      { type: 'RESTORE_STRIKE' },
      { type: 'BILL_DISPUTE_CORRECTION_REVERSAL' },
      { type: 'DECREMENT_COLLECTED_BAGS' },
      { type: 'REVOKE_PRIORITY_TOKEN' },
    ],
  };
}

function disputeResolveVenue(state: ReservationState): TransitionResult {
  if (state.status !== 'NO_SHOW') {
    throw new InvalidTransitionError(state.status, 'DISPUTE_RESOLVE_VENUE');
  }
  // Stays NO_SHOW (final); the strike stands.
  return { status: 'NO_SHOW', effects: [] };
}

function venueNoShow(state: ReservationState, ctx: Ctx): TransitionResult {
  if (state.status === 'NO_SHOW') {
    return replay('NO_SHOW');
  }
  if (state.status !== 'RESERVED') {
    throw new InvalidTransitionError(state.status, 'VENUE_NO_SHOW');
  }
  if (ctx.now.getTime() > noShowDeadline(state.windowEndUtc).getTime()) {
    throw new DeadlinePassedError('no-show');
  }
  return {
    status: 'NO_SHOW',
    effects: [
      { type: 'MARK_NO_SHOW_AT', at: ctx.now },
      { type: 'ISSUE_STRIKE', reason: 'NO_SHOW' },
      { type: 'PUSH_NO_SHOW_QUESTION' },
    ],
  };
}

function venueCancel(
  state: ReservationState,
  event: Extract<ReservationEvent, { type: 'VENUE_CANCEL' }>,
  ctx: Ctx,
): TransitionResult {
  // Idempotent: re-delivering the cancel (double tap, retried request) is a
  // no-op — including when a retry carries a different reason. The original
  // reason is the record of what actually happened; it can never be overwritten.
  if (state.status === 'CANCELLED_BY_VENUE') {
    return replay('CANCELLED_BY_VENUE');
  }
  if (state.status !== 'RESERVED') {
    throw new InvalidTransitionError(state.status, 'VENUE_CANCEL');
  }
  // Allowed any time while the reservation is live, but only up to the
  // collection deadline (windowEnd+60min) — after that the auto-close cron owns
  // the outcome (O8: silence = sale), and a venue cancel would dodge billing.
  if (ctx.now.getTime() > collectionDeadline(state.windowEndUtc).getTime()) {
    throw new DeadlinePassedError('venue-cancel');
  }
  // Buyer's no-fault outcome: the bag returns to the pool and the buyer is
  // notified — no strike, no billing. The reason is recorded for the
  // admin-only reliability score (venue-reliability.ts).
  return {
    status: 'CANCELLED_BY_VENUE',
    effects: [
      { type: 'RESTORE_INVENTORY' },
      { type: 'SET_CANCELLATION_REASON', reason: event.reason, note: event.note ?? null },
      { type: 'PUSH_VENUE_CANCELLED' },
    ],
  };
}

function autoClose(state: ReservationState): TransitionResult {
  // Only an unconfirmed (still RESERVED) reservation auto-closes. Any other
  // status (collected, cancelled, no-show, already auto-closed) is a safe no-op
  // — a cron rerun or a race must never override a terminal state or re-bill.
  if (state.status !== 'RESERVED') {
    return replay(state.status);
  }
  return {
    status: 'AUTO_CLOSED',
    effects: [{ type: 'BILL_BAG_FEE' }, { type: 'INCREMENT_COLLECTED_BAGS' }],
  };
}

function collect(
  state: ReservationState,
  eventType: string,
  ctx: Ctx,
  enforceLowerBound: boolean,
  via: Effect,
  extraEffects: readonly Effect[],
): TransitionResult {
  // Idempotent: already collected (e.g. double swipe, or swipe + venue scan) is a
  // no-op — the bag must be billed exactly once. Checked before the time guard
  // so a late re-delivery of an already-applied event never throws.
  if (state.status === 'COLLECTED') {
    return replay('COLLECTED');
  }
  if (state.status !== 'RESERVED') {
    throw new InvalidTransitionError(state.status, eventType);
  }
  // Collection time window. Upper bound is shared (windowEnd+60min); the
  // lower bound (windowStart−15min) applies to buyer swipes only.
  const nowMs = ctx.now.getTime();
  if (nowMs > collectionDeadline(state.windowEndUtc).getTime()) {
    throw new OutsideCollectionWindowError('after', eventType);
  }
  if (enforceLowerBound && nowMs < swipeWindowOpens(state.windowStartUtc).getTime()) {
    throw new OutsideCollectionWindowError('before', eventType);
  }
  return {
    status: 'COLLECTED',
    effects: [via, ...extraEffects, { type: 'BILL_BAG_FEE' }, { type: 'INCREMENT_COLLECTED_BAGS' }],
  };
}

/**
 * ADMIN_CANCEL: an admin releases a live reservation — banning a
 * buyer returns their RESERVED bags to the pool. The buyer's no-fault outcome
 * (CANCELLED_ON_TIME): inventory restored, NO strike, NO token, no billing.
 * No deadline guard — admin discretion. Idempotent: any already-cancelled
 * status is a no-op; terminal outcomes (collected/auto-closed/no-show) throw —
 * the caller's loop skips those.
 */
function adminCancel(state: ReservationState): TransitionResult {
  if (
    state.status === 'CANCELLED_ON_TIME' ||
    state.status === 'CANCELLED_LATE' ||
    state.status === 'CANCELLED_BY_VENUE'
  ) {
    return replay(state.status);
  }
  if (state.status !== 'RESERVED') {
    throw new InvalidTransitionError(state.status, 'ADMIN_CANCEL');
  }
  return { status: 'CANCELLED_ON_TIME', effects: [{ type: 'RESTORE_INVENTORY' }] };
}

function cancel(state: ReservationState, ctx: Ctx): TransitionResult {
  // Idempotent: re-cancelling is a no-op (no second inventory restore).
  if (state.status === 'CANCELLED_ON_TIME' || state.status === 'CANCELLED_LATE') {
    return replay(state.status);
  }
  if (state.status !== 'RESERVED') {
    throw new InvalidTransitionError(state.status, 'CANCEL');
  }

  const onTime = ctx.now.getTime() <= cancelCutoff(state.windowStartUtc).getTime();
  if (onTime) {
    return { status: 'CANCELLED_ON_TIME', effects: [{ type: 'RESTORE_INVENTORY' }] };
  }
  return {
    status: 'CANCELLED_LATE',
    effects: [{ type: 'RESTORE_INVENTORY' }, { type: 'ISSUE_STRIKE', reason: 'LATE_CANCEL' }],
  };
}
