/**
 * Owner-dashboard outcome math. Pure functions over already-counted
 * terminal outcomes; cancellations are excluded upstream (they release the bag
 * and bill nothing, so they belong to neither side of a pickup rate).
 *
 * AUTO_CLOSED mirrors billing: an unmarked reservation auto-closes as a
 * collected outcome (BILL_BAG_FEE + INCREMENT_COLLECTED_BAGS), so stats count
 * it as sold — the dashboard must agree with the invoice.
 */

export interface OutcomeCounts {
  readonly collected: number;
  readonly autoClosed: number;
  readonly noShow: number;
}

export function soldCount(counts: OutcomeCounts): number {
  return counts.collected + counts.autoClosed;
}

export function terminalTotal(counts: OutcomeCounts): number {
  return soldCount(counts) + counts.noShow;
}

/** Share of terminal outcomes that ended collected; null before any outcome exists. */
export function pickupRate(counts: OutcomeCounts): number | null {
  const total = terminalTotal(counts);
  return total === 0 ? null : soldCount(counts) / total;
}

/** Share of terminal outcomes that ended as no-show; null before any outcome exists. */
export function noShowRate(counts: OutcomeCounts): number | null {
  const total = terminalTotal(counts);
  return total === 0 ? null : counts.noShow / total;
}

/**
 * Anti-fraud threshold: the network expects a 5–10% no-show rate; a
 * venue STRICTLY above 25% turns red on the admin Pregled. A flag is a signal
 * for a human (mystery shopping / suspension) — never an automatic penalty.
 */
export const NO_SHOW_RED_FLAG = 0.25;

export function isNoShowRedFlag(rate: number | null): boolean {
  return rate !== null && rate > NO_SHOW_RED_FLAG;
}

/**
 * Relative change vs the previous period (0.2 = +20%). Null when the previous
 * period is 0 — "+∞%" is noise, the UI shows nothing instead.
 */
export function deltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / previous;
}

// ── Mission + offer-utilization metrics ───────────────

/**
 * CO₂e avoided per sold bag, in kg — a published average for a
 * surprise bag of surplus food. A business constant, not physics: change here,
 * every surface follows.
 */
export const CO2E_KG_PER_BAG = 2.7;

export function co2eSavedKg(bagsSold: number): number {
  return bagsSold * CO2E_KG_PER_BAG;
}

/**
 * Share of published bags that ended sold. Null before anything is published;
 * capped at 1 (a day's total can be lowered below already-sold bags).
 */
export function sellThroughRate(sold: number, published: number): number | null {
  if (published === 0) return null;
  return Math.min(1, sold / published);
}

/**
 * Average sold bags per weekday, Monday-first (index 0 = Monday), across the
 * given per-day series. Weekdays with no occurrences average to 0.
 */
export function weekdayAverages(days: readonly { date: string; bagsSold: number }[]): number[] {
  const sums = new Array<number>(7).fill(0);
  const counts = new Array<number>(7).fill(0);
  for (const day of days) {
    // getUTCDay: 0 = Sunday → shift to Monday-first.
    const weekday = (new Date(`${day.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    sums[weekday] = (sums[weekday] ?? 0) + day.bagsSold;
    counts[weekday] = (counts[weekday] ?? 0) + 1;
  }
  return sums.map((sum, index) => {
    const count = counts[index] ?? 0;
    return count === 0 ? 0 : sum / count;
  });
}

// ── Period + attention ────────────────────────────────────

/**
 * The comparison window for an arbitrary from–to range: the SAME number of
 * days immediately before it. Never one day against a whole month — this is
 * what keeps month-start deltas honest.
 */
export function previousWindow(start: string, end: string): { prevStart: string; prevEnd: string } {
  const dayMs = 24 * 60 * 60 * 1000;
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  const days = Math.round((endMs - startMs) / dayMs) + 1;
  const toISO = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return {
    prevStart: toISO(startMs - days * dayMs),
    prevEnd: toISO(startMs - dayMs),
  };
}

/** pp-difference between two nullable rates (null when either side is unknown). */
export function rateDelta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return current - previous;
}

/** UTC-anchored calendar-day shift of an ISO date (no local-timezone drift). */
export function shiftISO(dateISO: string, days: number): string {
  const date = new Date(`${dateISO}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface AttentionVenueInput {
  readonly venueId: string;
  readonly name: string;
  readonly publishedToday: number;
  readonly remainingToday: number;
  readonly outcomes: OutcomeCounts;
}

export type AttentionKind = 'NO_OFFER_TODAY' | 'HIGH_NO_SHOW' | 'SOLD_OUT_TODAY';

export interface AttentionSignal {
  readonly kind: AttentionKind;
  readonly venueId: string | null;
  readonly venueName: string | null;
  readonly value: number | null;
}

export const HIGH_NO_SHOW_THRESHOLD = 0.2;
export const MIN_OUTCOMES_FOR_RATE = 5;

/**
 * "Traži pažnju" — actionable signals derived from real data (no invented
 * urgency): venues that published nothing today, venues whose window no-show
 * rate tops 20% (with ≥5 outcomes so small samples don't cry wolf), and
 * venues sold out today (consider a bigger quantity).
 */
export function attentionSignals(venues: readonly AttentionVenueInput[]): AttentionSignal[] {
  const signals: AttentionSignal[] = [];

  const noOffer = venues.filter((venue) => venue.publishedToday === 0);
  if (noOffer.length > 0) {
    signals.push({ kind: 'NO_OFFER_TODAY', venueId: null, venueName: null, value: noOffer.length });
  }

  for (const venue of venues) {
    const total = venue.outcomes.collected + venue.outcomes.autoClosed + venue.outcomes.noShow;
    const rate = noShowRate(venue.outcomes);
    if (rate !== null && total >= MIN_OUTCOMES_FOR_RATE && rate > HIGH_NO_SHOW_THRESHOLD) {
      signals.push({
        kind: 'HIGH_NO_SHOW',
        venueId: venue.venueId,
        venueName: venue.name,
        value: rate,
      });
    }
  }

  for (const venue of venues) {
    if (venue.publishedToday > 0 && venue.remainingToday === 0) {
      signals.push({
        kind: 'SOLD_OUT_TODAY',
        venueId: venue.venueId,
        venueName: venue.name,
        value: null,
      });
    }
  }

  return signals;
}
