import type { BuyerCategoryOffer, BuyerOfferResponse } from '@so/contracts';

/** Pure display logic for the Discovery list — no business rules, render only. */

/** A group whose window ends within this is "Ističe uskoro" (urgency shelf). */
export const CLOSING_SOON_MS = 45 * 60_000;

export interface UrgencySplit {
  /** Most urgent first (soonest window end). */
  closingSoon: BuyerOfferResponse[];
  /** Everything else, input order preserved (distance sort upstream). */
  rest: BuyerOfferResponse[];
}

export function splitByUrgency(rows: BuyerOfferResponse[], now: Date): UrgencySplit {
  // The server never lists ended offers (S8), but the browse cache can hold a
  // just-expired row between refetches — it must not render anywhere.
  const alive = rows.filter((row) => row.windowEndUtc.getTime() > now.getTime());
  const closingSoon = alive
    .filter((row) => row.windowEndUtc.getTime() - now.getTime() <= CLOSING_SOON_MS)
    .sort((a, b) => a.windowEndUtc.getTime() - b.windowEndUtc.getTime());
  // Groups are one-per-venue — the venue id IS the group identity.
  const soonIds = new Set(closingSoon.map((row) => row.venue.id));
  return { closingSoon, rest: alive.filter((row) => !soonIds.has(row.venue.id)) };
}

/**
 * "Rezerviši ponovo": today's live group (ANY category with bags left) for a
 * venue from history — null when the venue has nothing to jump to right now.
 */
export function todaysOfferForVenue(
  venueId: string,
  offers: BuyerOfferResponse[] | undefined,
): BuyerOfferResponse | null {
  return (
    offers?.find(
      (row) => row.venue.id === venueId && row.offers.some((line) => line.bagCountRemaining > 0),
    ) ?? null
  );
}

/**
 * The category line a tap on the card targets: the first LIVE line in ladder
 * order (= server order); all-sold-out falls back to the first line so the
 * detail still opens (and renders it disabled).
 */
export function firstLiveOffer(group: BuyerOfferResponse): BuyerCategoryOffer | null {
  return group.offers.find((line) => line.bagCountRemaining > 0) ?? group.offers[0] ?? null;
}

export interface DetailSelection {
  /** The line to render: the LIVE row when it is still there, the buyer's own pick when it is not. */
  line: BuyerCategoryOffer;
  /** The picked category left the group — the venue closed it. Reserving is blocked. */
  vanished: boolean;
}

/**
 * Which category line the detail screen shows. `picked` is the buyer's
 * own tap in the „Izaberi kesu" picker, `routedOfferId` the line the list tap /
 * push landed on.
 *
 * The browse cache refetches every 30s and the venue can close a category
 * meanwhile. Silently falling back to another line would move the price card
 * AND the reserve target under the buyer's finger — they could tap „Rezerviši"
 * on an 800 RSD Gurman and get a 400 RSD Standard (or pay more than they
 * chose). So a vanished pick stays on screen, flagged; the screen renders it
 * unavailable and disables the button.
 */
export function detailSelection(
  group: BuyerOfferResponse,
  routedOfferId: string,
  picked: BuyerCategoryOffer | null,
): DetailSelection | null {
  const pickedId = picked?.dailyOfferId ?? routedOfferId;
  const live = group.offers.find((line) => line.dailyOfferId === pickedId);
  if (live) return { line: live, vanished: false };
  return picked ? { line: picked, vanished: true } : null;
}

/** The „još N kesa" pill counts the whole venue: sum over its categories. */
export function totalRemaining(group: BuyerOfferResponse): number {
  return group.offers.reduce((sum, line) => sum + line.bagCountRemaining, 0);
}
