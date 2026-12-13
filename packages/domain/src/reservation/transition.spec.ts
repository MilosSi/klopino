import {
  DeadlinePassedError,
  InvalidTransitionError,
  OutsideCollectionWindowError,
} from './errors';
import { transition } from './transition';
import type { ReservationEvent, ReservationState } from './types';

// window 19:30–20:30 local → stored UTC; cancel cutoff = 17:30 − 2h = 15:30Z
const reserved: ReservationState = {
  status: 'RESERVED',
  windowStartUtc: new Date('2026-06-15T17:30:00Z'),
  windowEndUtc: new Date('2026-06-15T18:30:00Z'),
  noShowMarkedAt: null,
  swipeAt: null,
  swipeLat: null,
  swipeLng: null,
  venueLat: 44.8167,
  venueLng: 20.4574,
};

describe('transition: CANCEL', () => {
  it('S5: cancelling before the cutoff is on-time, restores inventory, no strike', () => {
    const result = transition(
      reserved,
      { type: 'CANCEL' },
      { now: new Date('2026-06-15T14:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_ON_TIME');
    expect(result.effects).toEqual([{ type: 'RESTORE_INVENTORY' }]);
  });

  it('S5 boundary: cancelling exactly at the cutoff is still on-time', () => {
    const result = transition(
      reserved,
      { type: 'CANCEL' },
      { now: new Date('2026-06-15T15:30:00Z') },
    );
    expect(result.status).toBe('CANCELLED_ON_TIME');
  });

  it('S6: cancelling one second after the cutoff is late and issues a strike', () => {
    const result = transition(
      reserved,
      { type: 'CANCEL' },
      { now: new Date('2026-06-15T15:30:01Z') },
    );
    expect(result.status).toBe('CANCELLED_LATE');
    expect(result.effects).toEqual([
      { type: 'RESTORE_INVENTORY' },
      { type: 'ISSUE_STRIKE', reason: 'LATE_CANCEL' },
    ]);
  });

  it('is idempotent: cancelling an already-cancelled reservation is a no-op', () => {
    const cancelled: ReservationState = { ...reserved, status: 'CANCELLED_ON_TIME' };
    const result = transition(
      cancelled,
      { type: 'CANCEL' },
      { now: new Date('2026-06-15T14:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_ON_TIME');
    expect(result.effects).toEqual([]);
  });

  it('rejects cancelling a collected reservation (invalid transition)', () => {
    const collected: ReservationState = { ...reserved, status: 'COLLECTED' };
    expect(() =>
      transition(collected, { type: 'CANCEL' }, { now: new Date('2026-06-15T14:00:00Z') }),
    ).toThrow(InvalidTransitionError);
  });
});

describe('transition: COLLECT', () => {
  const now = { now: new Date('2026-06-15T18:00:00Z') };

  it('S1: venue confirm collects the bag and bills exactly once', () => {
    const result = transition(reserved, { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' }, now);
    expect(result.status).toBe('COLLECTED');
    expect(result.effects).toEqual([
      { type: 'SET_COLLECTED_VIA', via: 'VENUE_CODE' },
      { type: 'BILL_BAG_FEE' },
      { type: 'INCREMENT_COLLECTED_BAGS' },
    ]);
  });

  it('S9: venue confirm via phone-suffix lookup also collects', () => {
    const result = transition(reserved, { type: 'VENUE_CONFIRM', via: 'PHONE_LOOKUP' }, now);
    expect(result.status).toBe('COLLECTED');
    expect(result.effects[0]).toEqual({ type: 'SET_COLLECTED_VIA', via: 'PHONE_LOOKUP' });
  });

  it('S2: buyer swipe collects, records gps+time, and bills once', () => {
    const swipeAt = new Date('2026-06-15T18:05:00Z');
    const result = transition(
      reserved,
      { type: 'BUYER_SWIPE', at: swipeAt, lat: 44.8, lng: 20.4 },
      now,
    );
    expect(result.status).toBe('COLLECTED');
    expect(result.effects).toEqual([
      { type: 'SET_COLLECTED_VIA', via: 'BUYER_SWIPE' },
      { type: 'RECORD_SWIPE', at: swipeAt, lat: 44.8, lng: 20.4 },
      { type: 'BILL_BAG_FEE' },
      { type: 'INCREMENT_COLLECTED_BAGS' },
    ]);
  });

  it('S2 idempotent: a second swipe on a collected reservation does NOT bill again', () => {
    const collected: ReservationState = { ...reserved, status: 'COLLECTED' };
    const result = transition(
      collected,
      { type: 'BUYER_SWIPE', at: new Date('2026-06-15T18:06:00Z'), lat: 44.8, lng: 20.4 },
      now,
    );
    expect(result.status).toBe('COLLECTED');
    expect(result.effects).toEqual([]);
  });

  it('idempotent: venue confirm after the bag is already collected does NOT bill again', () => {
    const collected: ReservationState = { ...reserved, status: 'COLLECTED' };
    const result = transition(collected, { type: 'VENUE_CONFIRM', via: 'ADMIN' }, now);
    expect(result.effects).toEqual([]);
  });

  it('rejects collecting a cancelled reservation (invalid transition)', () => {
    const cancelled: ReservationState = { ...reserved, status: 'CANCELLED_ON_TIME' };
    expect(() => transition(cancelled, { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' }, now)).toThrow(
      InvalidTransitionError,
    );
  });
});

// Collection time windows. window 17:30Z–18:30Z → collection deadline
// (= no-show deadline) 19:30Z; swipe opens at windowStart−15min = 17:15Z.
describe('transition: collection window (H2)', () => {
  describe('VENUE_CONFIRM — no lower bound, closes at windowEnd+60min', () => {
    it('collects well before the window opens (staff is present)', () => {
      const result = transition(
        reserved,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        { now: new Date('2026-06-15T10:00:00Z') },
      );
      expect(result.status).toBe('COLLECTED');
    });

    it('collects exactly at the deadline (boundary, inclusive)', () => {
      const result = transition(
        reserved,
        { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
        { now: new Date('2026-06-15T19:30:00Z') },
      );
      expect(result.status).toBe('COLLECTED');
    });

    it('rejects one second after the deadline', () => {
      expect(() =>
        transition(
          reserved,
          { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
          { now: new Date('2026-06-15T19:30:01Z') },
        ),
      ).toThrow(OutsideCollectionWindowError);
    });
  });

  describe('BUYER_SWIPE — opens at windowStart−15min, closes at windowEnd+60min', () => {
    const swipe = (atISO: string) =>
      transition(
        reserved,
        {
          type: 'BUYER_SWIPE',
          at: new Date(atISO),
          lat: 44.8,
          lng: 20.4,
        },
        { now: new Date(atISO) },
      );

    it('collects exactly when the swipe window opens (boundary, inclusive)', () => {
      expect(swipe('2026-06-15T17:15:00Z').status).toBe('COLLECTED');
    });

    it('rejects a swipe one second before the window opens', () => {
      expect(() => swipe('2026-06-15T17:14:59Z')).toThrow(OutsideCollectionWindowError);
    });

    it('collects exactly at the deadline (boundary, inclusive)', () => {
      expect(swipe('2026-06-15T19:30:00Z').status).toBe('COLLECTED');
    });

    it('rejects a swipe one second after the deadline', () => {
      expect(() => swipe('2026-06-15T19:30:01Z')).toThrow(OutsideCollectionWindowError);
    });
  });

  it('the window guard does not break idempotency (re-confirm out-of-window is a no-op)', () => {
    const collected: ReservationState = { ...reserved, status: 'COLLECTED' };
    const result = transition(
      collected,
      { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
      { now: new Date('2026-06-16T10:00:00Z') }, // long after the deadline
    );
    expect(result.status).toBe('COLLECTED');
    expect(result.effects).toEqual([]);
  });
});

// window ends 18:30Z → no-show deadline = 19:30Z
describe('transition: VENUE_NO_SHOW (S4)', () => {
  it('marks no-show with a strike + push, and does NOT bill', () => {
    const at = new Date('2026-06-15T19:00:00Z');
    const result = transition(reserved, { type: 'VENUE_NO_SHOW' }, { now: at });
    expect(result.status).toBe('NO_SHOW');
    expect(result.effects).toEqual([
      { type: 'MARK_NO_SHOW_AT', at },
      { type: 'ISSUE_STRIKE', reason: 'NO_SHOW' },
      { type: 'PUSH_NO_SHOW_QUESTION' },
    ]);
  });

  it('boundary: exactly at the no-show deadline is still allowed', () => {
    const result = transition(
      reserved,
      { type: 'VENUE_NO_SHOW' },
      { now: new Date('2026-06-15T19:30:00Z') },
    );
    expect(result.status).toBe('NO_SHOW');
  });

  it('rejects marking no-show after the deadline', () => {
    expect(() =>
      transition(reserved, { type: 'VENUE_NO_SHOW' }, { now: new Date('2026-06-15T19:30:01Z') }),
    ).toThrow(DeadlinePassedError);
  });

  it('is idempotent: re-marking an existing no-show is a no-op', () => {
    const noShow: ReservationState = { ...reserved, status: 'NO_SHOW' };
    const result = transition(
      noShow,
      { type: 'VENUE_NO_SHOW' },
      { now: new Date('2026-06-15T19:00:00Z') },
    );
    expect(result.effects).toEqual([]);
  });
});

describe('transition: AUTO_CLOSE (S3, cron)', () => {
  const at = { now: new Date('2026-06-15T19:30:00Z') };

  it('closes an unconfirmed reservation as collected and bills (silence = sale)', () => {
    const result = transition(reserved, { type: 'AUTO_CLOSE' }, at);
    expect(result.status).toBe('AUTO_CLOSED');
    expect(result.effects).toEqual([
      { type: 'BILL_BAG_FEE' },
      { type: 'INCREMENT_COLLECTED_BAGS' },
    ]);
  });

  it('cron rerun is idempotent: AUTO_CLOSE on an already auto-closed reservation does not re-bill', () => {
    const closed: ReservationState = { ...reserved, status: 'AUTO_CLOSED' };
    expect(transition(closed, { type: 'AUTO_CLOSE' }, at).effects).toEqual([]);
  });

  it('does not override or re-bill a reservation already collected', () => {
    const collected: ReservationState = { ...reserved, status: 'COLLECTED' };
    const result = transition(collected, { type: 'AUTO_CLOSE' }, at);
    expect(result.status).toBe('COLLECTED');
    expect(result.effects).toEqual([]);
  });

  it('does not override a no-show', () => {
    const noShow: ReservationState = { ...reserved, status: 'NO_SHOW' };
    expect(transition(noShow, { type: 'AUTO_CLOSE' }, at).status).toBe('NO_SHOW');
  });
});

describe('transition: disputes (S7)', () => {
  // a no-show reservation, marked at 19:00 → dispute deadline = next day 19:00
  const noShow: ReservationState = {
    ...reserved,
    status: 'NO_SHOW',
    noShowMarkedAt: new Date('2026-06-15T19:00:00Z'),
  };
  // Buyer-favour billing is a corrective event (DISPUTE_CORRECTION), not a plain
  // BAG_FEE — the venue falsely marked no-show, so the fee is reinstated as a
  // correction (CLAUDE.md: a dispute won by the buyer creates a corrective
  // billing event, it does not rewrite history).
  const buyerFavourEffects = [
    { type: 'REMOVE_STRIKE' },
    { type: 'BILL_DISPUTE_CORRECTION' },
    { type: 'INCREMENT_COLLECTED_BAGS' },
    { type: 'RED_FLAG_VENUE' },
  ];

  it('S7b: admin resolves for the buyer when the dispute was opened within 24h', () => {
    const result = transition(
      noShow,
      { type: 'DISPUTE_RESOLVE_BUYER', disputeOpenedAt: new Date('2026-06-15T20:00:00Z') },
      { now: new Date('2026-06-16T10:00:00Z') },
    );
    expect(result.status).toBe('COLLECTED');
    expect(result.effects).toEqual(buyerFavourEffects);
  });

  it('S7b: rejects a dispute opened after the 24h deadline', () => {
    expect(() =>
      transition(
        noShow,
        { type: 'DISPUTE_RESOLVE_BUYER', disputeOpenedAt: new Date('2026-06-16T19:00:01Z') },
        { now: new Date('2026-06-16T20:00:00Z') },
      ),
    ).toThrow(DeadlinePassedError);
  });

  it('S7c: admin resolves for the venue — stays NO_SHOW, strike stands', () => {
    const result = transition(
      noShow,
      { type: 'DISPUTE_RESOLVE_VENUE' },
      { now: new Date('2026-06-16T10:00:00Z') },
    );
    expect(result.status).toBe('NO_SHOW');
    expect(result.effects).toEqual([]);
  });

  it('is idempotent: resolving an already-collected dispute is a no-op', () => {
    const collected: ReservationState = { ...noShow, status: 'COLLECTED' };
    const result = transition(
      collected,
      { type: 'DISPUTE_RESOLVE_BUYER', disputeOpenedAt: new Date('2026-06-15T20:00:00Z') },
      { now: new Date('2026-06-16T10:00:00Z') },
    );
    expect(result.effects).toEqual([]);
  });
});

describe('transition: dispute decision override — storno', () => {
  // Reservation of a disputed no-show: noShowMarkedAt is always non-null.
  const noShow: ReservationState = {
    ...reserved,
    status: 'NO_SHOW',
    noShowMarkedAt: new Date('2026-06-15T19:00:00Z'),
  };
  // After a buyer-favour resolution the reservation is COLLECTED but keeps
  // its no-show history (noShowMarkedAt survives — it is the record).
  const collectedAfterDispute: ReservationState = { ...noShow, status: 'COLLECTED' };
  const buyerFavourEffects = [
    { type: 'REMOVE_STRIKE' },
    { type: 'BILL_DISPUTE_CORRECTION' },
    { type: 'INCREMENT_COLLECTED_BAGS' },
    { type: 'RED_FLAG_VENUE' },
  ];
  const venueOverrideEffects = [
    { type: 'RESTORE_STRIKE' },
    { type: 'BILL_DISPUTE_CORRECTION_REVERSAL' },
    { type: 'DECREMENT_COLLECTED_BAGS' },
    { type: 'REVOKE_PRIORITY_TOKEN' },
  ];

  describe('DISPUTE_OVERRIDE_BUYER (was RESOLVED_VENUE, buyer wins after all)', () => {
    it('NO_SHOW → COLLECTED with the buyer-favour effects', () => {
      const result = transition(
        noShow,
        { type: 'DISPUTE_OVERRIDE_BUYER' },
        { now: new Date('2026-06-20T10:00:00Z') },
      );
      expect(result.status).toBe('COLLECTED');
      expect(result.effects).toEqual(buyerFavourEffects);
    });

    it('has NO 24h deadline: works long after disputeDeadline(noShowMarkedAt)', () => {
      // 30 days after the no-show — a resolve-buyer would be deadline-blocked;
      // an override is admin discretion (the filing deadline was honoured at
      // filing time), so it must still go through.
      const result = transition(
        noShow,
        { type: 'DISPUTE_OVERRIDE_BUYER' },
        { now: new Date('2026-07-15T19:00:00Z') },
      );
      expect(result.status).toBe('COLLECTED');
    });

    it('is idempotent: an already-COLLECTED reservation is a no-op success', () => {
      const result = transition(
        collectedAfterDispute,
        { type: 'DISPUTE_OVERRIDE_BUYER' },
        { now: new Date('2026-06-20T10:00:00Z') },
      );
      expect(result.status).toBe('COLLECTED');
      expect(result.effects).toEqual([]);
    });

    it('rejects a RESERVED reservation (nothing to override)', () => {
      expect(() =>
        transition(
          reserved,
          { type: 'DISPUTE_OVERRIDE_BUYER' },
          { now: new Date('2026-06-20T10:00:00Z') },
        ),
      ).toThrow(InvalidTransitionError);
    });

    it('rejects a NO_SHOW without a noShowMarkedAt (corrupt state)', () => {
      expect(() =>
        transition(
          { ...noShow, noShowMarkedAt: null },
          { type: 'DISPUTE_OVERRIDE_BUYER' },
          { now: new Date('2026-06-20T10:00:00Z') },
        ),
      ).toThrow(InvalidTransitionError);
    });
  });

  describe('DISPUTE_OVERRIDE_VENUE (was (AUTO_)RESOLVED_BUYER, venue wins after all)', () => {
    it('COLLECTED → NO_SHOW with the compensating effects, in order', () => {
      const result = transition(
        collectedAfterDispute,
        { type: 'DISPUTE_OVERRIDE_VENUE' },
        { now: new Date('2026-06-20T10:00:00Z') },
      );
      expect(result.status).toBe('NO_SHOW');
      expect(result.effects).toEqual(venueOverrideEffects);
    });

    it('is idempotent: an already-NO_SHOW reservation is a no-op success', () => {
      const result = transition(
        noShow,
        { type: 'DISPUTE_OVERRIDE_VENUE' },
        { now: new Date('2026-06-20T10:00:00Z') },
      );
      expect(result.status).toBe('NO_SHOW');
      expect(result.effects).toEqual([]);
    });

    it('rejects a COLLECTED reservation with no no-show history (never disputed)', () => {
      expect(() =>
        transition(
          { ...collectedAfterDispute, noShowMarkedAt: null },
          { type: 'DISPUTE_OVERRIDE_VENUE' },
          { now: new Date('2026-06-20T10:00:00Z') },
        ),
      ).toThrow(InvalidTransitionError);
    });

    it('rejects a RESERVED reservation', () => {
      expect(() =>
        transition(
          reserved,
          { type: 'DISPUTE_OVERRIDE_VENUE' },
          { now: new Date('2026-06-20T10:00:00Z') },
        ),
      ).toThrow(InvalidTransitionError);
    });

    it('rejects a CANCELLED_BY_VENUE reservation (no dispute path exists there)', () => {
      expect(() =>
        transition(
          { ...noShow, status: 'CANCELLED_BY_VENUE' },
          { type: 'DISPUTE_OVERRIDE_VENUE' },
          { now: new Date('2026-06-20T10:00:00Z') },
        ),
      ).toThrow(InvalidTransitionError);
    });
  });
});

describe('DISPUTE_AUTO_RESOLVE (buyer provides a fresh swipe)', () => {
  const base = {
    status: 'NO_SHOW' as const,
    windowStartUtc: new Date('2026-06-15T17:00:00Z'),
    windowEndUtc: new Date('2026-06-15T19:00:00Z'),
    noShowMarkedAt: new Date('2026-06-15T20:00:00Z'),
    swipeAt: null,
    swipeLat: null,
    swipeLng: null,
    venueLat: 44.8,
    venueLng: 20.4,
  };
  const inWindowAtVenue = {
    type: 'DISPUTE_AUTO_RESOLVE' as const,
    at: new Date('2026-06-15T18:00:00Z'),
    lat: 44.8,
    lng: 20.4,
  };

  it('a swipe at the venue within the window → COLLECTED with RECORD_SWIPE + buyer-favour effects', () => {
    const r = transition(base, inWindowAtVenue, { now: new Date('2026-06-15T20:30:00Z') });
    expect(r.status).toBe('COLLECTED');
    expect(r.effects[0]).toEqual({
      type: 'RECORD_SWIPE',
      at: inWindowAtVenue.at,
      lat: 44.8,
      lng: 20.4,
    });
    expect(r.effects).toContainEqual({ type: 'BILL_DISPUTE_CORRECTION' });
    expect(r.effects).toContainEqual({ type: 'REMOVE_STRIKE' });
    expect(r.effects).toContainEqual({ type: 'RED_FLAG_VENUE' });
  });

  it('a swipe OUTSIDE the window → InvalidTransition (stays NO_SHOW)', () => {
    expect(() =>
      transition(
        base,
        { ...inWindowAtVenue, at: new Date('2026-06-15T22:00:00Z') },
        { now: new Date('2026-06-15T22:00:00Z') },
      ),
    ).toThrow();
  });

  it('a swipe TOO FAR from the venue → InvalidTransition', () => {
    expect(() =>
      transition(
        base,
        { ...inWindowAtVenue, lat: 45.9, lng: 21.9 },
        { now: new Date('2026-06-15T20:30:00Z') },
      ),
    ).toThrow();
  });

  it('an already-COLLECTED reservation is an idempotent no-op', () => {
    const r = transition({ ...base, status: 'COLLECTED' }, inWindowAtVenue, {
      now: new Date('2026-06-15T20:30:00Z'),
    });
    expect(r.status).toBe('COLLECTED');
    expect(r.effects).toEqual([]);
  });

  it('a DST-transition date: in-window swipe still resolves', () => {
    const dst = {
      ...base,
      windowStartUtc: new Date('2026-03-29T00:30:00Z'),
      windowEndUtc: new Date('2026-03-29T02:30:00Z'),
      noShowMarkedAt: new Date('2026-03-29T03:30:00Z'),
    };
    const r = transition(
      dst,
      { type: 'DISPUTE_AUTO_RESOLVE', at: new Date('2026-03-29T01:30:00Z'), lat: 44.8, lng: 20.4 },
      { now: new Date('2026-03-29T04:00:00Z') },
    );
    expect(r.status).toBe('COLLECTED');
  });
});

describe('transition: VENUE_CANCEL (venue cancels the day with existing reservations)', () => {
  it('cancels a reserved bag: inventory restored, buyer notified — NO strike, NO billing', () => {
    const result = transition(
      reserved,
      { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
      { now: new Date('2026-06-15T16:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_BY_VENUE');
    expect(result.effects).toEqual([
      { type: 'RESTORE_INVENTORY' },
      { type: 'SET_CANCELLATION_REASON', reason: 'VENUE_CLOSED', note: null },
      { type: 'PUSH_VENUE_CANCELLED' },
    ]);
  });

  it('is allowed inside the pickup window (the venue may realize late)', () => {
    const result = transition(
      reserved,
      { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
      { now: new Date('2026-06-15T17:45:00Z') },
    );
    expect(result.status).toBe('CANCELLED_BY_VENUE');
  });

  it('boundary: exactly at windowEnd+60min is still allowed', () => {
    const result = transition(
      reserved,
      { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
      { now: new Date('2026-06-15T19:30:00Z') },
    );
    expect(result.status).toBe('CANCELLED_BY_VENUE');
  });

  it('rejects after windowEnd+60min — auto-close owns the outcome (O8: silence = sale)', () => {
    expect(() =>
      transition(
        reserved,
        { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
        { now: new Date('2026-06-15T19:30:01Z') },
      ),
    ).toThrow(DeadlinePassedError);
  });

  it('is idempotent: re-cancelling an already venue-cancelled reservation is a no-op', () => {
    const cancelled: ReservationState = { ...reserved, status: 'CANCELLED_BY_VENUE' };
    const result = transition(
      cancelled,
      { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
      { now: new Date('2026-06-15T16:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_BY_VENUE');
    expect(result.effects).toEqual([]);
  });

  it('rejects on a collected reservation (invalid transition)', () => {
    const collected: ReservationState = { ...reserved, status: 'COLLECTED' };
    expect(() =>
      transition(
        collected,
        { type: 'VENUE_CANCEL', reason: 'VENUE_CLOSED' },
        { now: new Date('2026-06-15T16:00:00Z') },
      ),
    ).toThrow(InvalidTransitionError);
  });

  it('a buyer CANCEL cannot land on a venue-cancelled reservation (no double restore)', () => {
    const cancelled: ReservationState = { ...reserved, status: 'CANCELLED_BY_VENUE' };
    expect(() =>
      transition(cancelled, { type: 'CANCEL' }, { now: new Date('2026-06-15T14:00:00Z') }),
    ).toThrow(InvalidTransitionError);
  });

  it('SET_CANCELLATION_REASON carries the note when the reason is OTHER', () => {
    const result = transition(
      reserved,
      { type: 'VENUE_CANCEL', reason: 'OTHER', note: 'roof leak, closing early' },
      { now: new Date('2026-06-15T16:00:00Z') },
    );
    expect(result.effects).toContainEqual({
      type: 'SET_CANCELLATION_REASON',
      reason: 'OTHER',
      note: 'roof leak, closing early',
    });
  });

  it('idempotent re-delivery with a DIFFERENT reason is a no-op — the original reason is never overwritten', () => {
    const cancelled: ReservationState = { ...reserved, status: 'CANCELLED_BY_VENUE' };
    const result = transition(
      cancelled,
      { type: 'VENUE_CANCEL', reason: 'STAFF_ERROR' },
      { now: new Date('2026-06-15T16:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_BY_VENUE');
    expect(result.effects).toEqual([]);
  });
});

describe("transition: ADMIN_CANCEL (ban cancels the buyer's live reservations)", () => {
  it('cancels a RESERVED reservation with ONLY an inventory restore — no strike, no billing, no token', () => {
    const result = transition(
      reserved,
      { type: 'ADMIN_CANCEL' },
      { now: new Date('2026-06-15T16:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_ON_TIME');
    expect(result.effects).toEqual([{ type: 'RESTORE_INVENTORY' }]);
  });

  it('has no deadline guard — admin discretion works even past the collection deadline', () => {
    const result = transition(
      reserved,
      { type: 'ADMIN_CANCEL' },
      { now: new Date('2026-06-16T09:00:00Z') },
    );
    expect(result.status).toBe('CANCELLED_ON_TIME');
  });

  it('is idempotent: every already-cancelled status is a no-op', () => {
    for (const status of ['CANCELLED_ON_TIME', 'CANCELLED_LATE', 'CANCELLED_BY_VENUE'] as const) {
      const state: ReservationState = { ...reserved, status };
      const result = transition(
        state,
        { type: 'ADMIN_CANCEL' },
        { now: new Date('2026-06-15T16:00:00Z') },
      );
      expect(result.status).toBe(status);
      expect(result.effects).toEqual([]);
    }
  });

  it('throws InvalidTransitionError for terminal outcomes (COLLECTED / AUTO_CLOSED / NO_SHOW)', () => {
    for (const status of ['COLLECTED', 'AUTO_CLOSED', 'NO_SHOW'] as const) {
      const state: ReservationState = { ...reserved, status };
      expect(() =>
        transition(state, { type: 'ADMIN_CANCEL' }, { now: new Date('2026-06-15T16:00:00Z') }),
      ).toThrow(InvalidTransitionError);
    }
  });
});

// A re-delivered event (double tap, cron rerun, retried request) must be
// reported as a replay so the caller writes nothing — not a second event-log
// row, not a fresh updatedAt. A real decision that happens to keep the status
// (the venue winning a dispute keeps NO_SHOW) is NOT a replay: its event row
// is the record of that decision.
describe('transition: replay detection', () => {
  const at = { now: new Date('2026-06-15T18:00:00Z') };
  const noShow: ReservationState = {
    ...reserved,
    status: 'NO_SHOW',
    noShowMarkedAt: new Date('2026-06-15T19:00:00Z'),
  };
  const swipe = { at: new Date('2026-06-15T18:05:00Z'), lat: 44.8167, lng: 20.4574 };

  it.each([
    [
      'CANCEL on a cancelled reservation',
      { ...reserved, status: 'CANCELLED_ON_TIME' },
      { type: 'CANCEL' },
    ],
    [
      'VENUE_CONFIRM on a collected reservation',
      { ...reserved, status: 'COLLECTED' },
      { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' },
    ],
    [
      'BUYER_SWIPE on a collected reservation',
      { ...reserved, status: 'COLLECTED' },
      { type: 'BUYER_SWIPE', ...swipe },
    ],
    ['VENUE_NO_SHOW on a no-show', noShow, { type: 'VENUE_NO_SHOW' }],
    [
      'VENUE_CANCEL on a venue-cancelled reservation',
      { ...reserved, status: 'CANCELLED_BY_VENUE' },
      { type: 'VENUE_CANCEL', reason: 'OTHER', note: null },
    ],
    [
      'AUTO_CLOSE on a collected reservation',
      { ...reserved, status: 'COLLECTED' },
      { type: 'AUTO_CLOSE' },
    ],
    [
      'DISPUTE_AUTO_RESOLVE on a collected reservation',
      { ...reserved, status: 'COLLECTED' },
      { type: 'DISPUTE_AUTO_RESOLVE', ...swipe },
    ],
    [
      'DISPUTE_RESOLVE_BUYER on a collected reservation',
      { ...reserved, status: 'COLLECTED' },
      { type: 'DISPUTE_RESOLVE_BUYER', disputeOpenedAt: new Date('2026-06-15T20:00:00Z') },
    ],
    [
      'DISPUTE_OVERRIDE_BUYER on a collected reservation',
      { ...reserved, status: 'COLLECTED' },
      { type: 'DISPUTE_OVERRIDE_BUYER' },
    ],
    ['DISPUTE_OVERRIDE_VENUE on a no-show', noShow, { type: 'DISPUTE_OVERRIDE_VENUE' }],
    [
      'ADMIN_CANCEL on a cancelled reservation',
      { ...reserved, status: 'CANCELLED_BY_VENUE' },
      { type: 'ADMIN_CANCEL' },
    ],
  ] as const)('%s is a replay with no effects', (_name, state, event) => {
    const result = transition(state as ReservationState, event as ReservationEvent, at);
    expect(result).toEqual({ status: state.status, effects: [], replay: true });
  });

  it('a first-time transition is not a replay', () => {
    const result = transition(reserved, { type: 'VENUE_CONFIRM', via: 'VENUE_CODE' }, at);
    expect(result.replay).toBeUndefined();
  });

  it('the venue winning a dispute keeps NO_SHOW but is a decision, not a replay', () => {
    const result = transition(noShow, { type: 'DISPUTE_RESOLVE_VENUE' }, at);
    expect(result).toEqual({ status: 'NO_SHOW', effects: [] });
    expect(result.replay).toBeUndefined();
  });
});
