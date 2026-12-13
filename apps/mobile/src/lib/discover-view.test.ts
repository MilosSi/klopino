import type { BuyerCategoryOffer, BuyerOfferResponse } from '@so/contracts';
import {
  CLOSING_SOON_MS,
  detailSelection,
  firstLiveOffer,
  splitByUrgency,
  todaysOfferForVenue,
  totalRemaining,
} from './discover-view';

function line(over: Partial<BuyerCategoryOffer> = {}): BuyerCategoryOffer {
  return {
    dailyOfferId: '019795b1-0000-7000-8000-000000000001',
    category: 'STANDARD',
    price: 400,
    bagCountRemaining: 3,
    ...over,
  };
}

function group(over: Partial<BuyerOfferResponse> & { venueId?: string }): BuyerOfferResponse {
  const { venueId, ...rest } = over;
  return {
    date: '2026-07-14',
    priceFrom: 400,
    windowStartUtc: new Date('2026-07-14T16:00:00Z'),
    windowEndUtc: new Date('2026-07-14T18:30:00Z'),
    cancellableUntil: new Date('2026-07-14T14:00:00Z'),
    offers: [line()],
    venue: {
      id: venueId ?? '019795b1-0000-7000-8000-0000000000b1',
      name: 'Pekara Ogled',
      address: 'A',
      lat: 44.8,
      lng: 20.4,
      type: 'BAKERY',
      logoUrl: null,
      bagDescription: null,
      rating: null,
      reliable: false,
    },
    ...rest,
  };
}

describe('splitByUrgency (the "Ističe uskoro" shelf)', () => {
  const now = new Date('2026-07-14T18:00:00Z');
  it('a group inside the last 45 minutes is closing soon; others are not', () => {
    const soon = group({ venueId: 'v-soon', windowEndUtc: new Date('2026-07-14T18:30:00Z') });
    const later = group({ venueId: 'v-later', windowEndUtc: new Date('2026-07-14T20:00:00Z') });
    const split = splitByUrgency([later, soon], now);
    expect(split.closingSoon.map((row) => row.venue.id)).toEqual(['v-soon']);
    expect(split.rest.map((row) => row.venue.id)).toEqual(['v-later']);
  });
  it('boundary: exactly 45min left is closing soon; exactly 0 left is not listed', () => {
    const exact = group({ venueId: 'v-exact', windowEndUtc: new Date('2026-07-14T18:45:00Z') });
    const over = group({ venueId: 'v-over', windowEndUtc: new Date('2026-07-14T18:00:00Z') });
    const split = splitByUrgency([exact, over], now);
    expect(split.closingSoon.length).toBe(1);
    expect(split.rest.length).toBe(0);
  });
  it('closing-soon groups sort by window end (most urgent first), rest keeps input order', () => {
    const a = group({ venueId: 'v-a', windowEndUtc: new Date('2026-07-14T18:40:00Z') });
    const b = group({ venueId: 'v-b', windowEndUtc: new Date('2026-07-14T18:10:00Z') });
    const split = splitByUrgency([a, b], now);
    expect(split.closingSoon.map((row) => row.venue.id)).toEqual(['v-b', 'v-a']);
  });
  it('constant is 45 minutes', () => {
    expect(CLOSING_SOON_MS).toBe(45 * 60_000);
  });
});

describe('todaysOfferForVenue ("Rezerviši ponovo" from history)', () => {
  it('returns the venue GROUP when ANY of its categories has bags left, null otherwise', () => {
    const live = group({
      venueId: 'v-1',
      offers: [
        line({ dailyOfferId: 'std', bagCountRemaining: 0 }),
        line({ dailyOfferId: 'gur', category: 'GURMAN', price: 800, bagCountRemaining: 1 }),
      ],
    });
    const soldOut = group({
      venueId: 'v-2',
      offers: [line({ dailyOfferId: 'x', bagCountRemaining: 0 })],
    });
    const list = [live, soldOut];
    expect(todaysOfferForVenue('v-1', list)?.venue.id).toBe('v-1');
    expect(todaysOfferForVenue('v-2', list)).toBeNull();
    expect(todaysOfferForVenue('v-3', list)).toBeNull();
    expect(todaysOfferForVenue('v-1', undefined)).toBeNull();
  });
});

describe('firstLiveOffer (navigation/reserve target from a group)', () => {
  it('returns the first category line with bags left (ladder order = server order)', () => {
    const g = group({
      offers: [
        line({ dailyOfferId: 'std', bagCountRemaining: 0 }),
        line({ dailyOfferId: 'pre', category: 'PREMIUM', price: 600, bagCountRemaining: 2 }),
        line({ dailyOfferId: 'gur', category: 'GURMAN', price: 800, bagCountRemaining: 1 }),
      ],
    });
    expect(firstLiveOffer(g)?.dailyOfferId).toBe('pre');
  });
  it('falls back to the first line when everything is sold out', () => {
    const g = group({
      offers: [
        line({ dailyOfferId: 'std', bagCountRemaining: 0 }),
        line({ dailyOfferId: 'gur', category: 'GURMAN', price: 800, bagCountRemaining: 0 }),
      ],
    });
    expect(firstLiveOffer(g)?.dailyOfferId).toBe('std');
  });
});

describe('detailSelection (the picked category survives a browse refetch)', () => {
  const std = line({ dailyOfferId: 'std', bagCountRemaining: 3 });
  const gur = line({ dailyOfferId: 'gur', category: 'GURMAN', price: 800, bagCountRemaining: 1 });

  it('no explicit pick → the routed line, live', () => {
    const picked = detailSelection(group({ offers: [std, gur] }), 'gur', null);
    expect(picked).toEqual({ line: gur, vanished: false });
  });

  it('an explicit pick wins over the routed offer, and stays live data', () => {
    // Fresh line object (a refetch rebuilds them): the LIVE row must be
    // returned, so a changed bag count reaches the screen.
    const refetched = line({
      dailyOfferId: 'gur',
      category: 'GURMAN',
      price: 800,
      bagCountRemaining: 0,
    });
    const picked = detailSelection(group({ offers: [std, refetched] }), 'std', gur);
    expect(picked?.line.bagCountRemaining).toBe(0);
    expect(picked?.vanished).toBe(false);
  });

  it('the picked category vanished from the group → keep it, flagged, never switch price', () => {
    const picked = detailSelection(group({ offers: [std] }), 'std', gur);
    expect(picked?.vanished).toBe(true);
    // The price card must NOT fall back to the 400 RSD Standard line.
    expect(picked?.line.price).toBe(800);
    expect(picked?.line.category).toBe('GURMAN');
  });

  it('no pick and the routed offer is gone → nothing to show', () => {
    expect(detailSelection(group({ offers: [std] }), 'gur', null)).toBeNull();
  });
});

describe('totalRemaining (the „još N kesa" pill sums the categories)', () => {
  it('sums bagCountRemaining over the group', () => {
    const g = group({
      offers: [
        line({ dailyOfferId: 'std', bagCountRemaining: 3 }),
        line({ dailyOfferId: 'gur', category: 'GURMAN', price: 800, bagCountRemaining: 1 }),
      ],
    });
    expect(totalRemaining(g)).toBe(4);
    expect(totalRemaining(group({ offers: [line({ bagCountRemaining: 0 })] }))).toBe(0);
  });
});
