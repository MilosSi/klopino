import type { BagCategory, DailyOfferStatus, PublishMode } from './enums';
import { belgradeWindowToUtc } from './time';

// Offer-engine pure logic: which templates publish on a given day, the daily
// offer they produce, and how a venue's "danas N / danas ništa" tap reshapes an
// offer's counts. No I/O — the cron/service does the querying and writing.

/** ISO weekday of a calendar date: Monday=1 .. Sunday=7. */
export function isoWeekday(dateISO: string): number {
  const [year, month, day] = dateISO.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new Error(`Invalid date: "${dateISO}"`);
  }
  // A calendar date maps to exactly one weekday (no DST ambiguity); read it off
  // a UTC-anchored Date so the host timezone can't shift it.
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 7 : jsDay;
}

/** True if the template is scheduled to publish on the given date. */
export function templatePublishesOn(daysOfWeek: readonly number[], dateISO: string): boolean {
  return daysOfWeek.includes(isoWeekday(dateISO));
}

/**
 * The template SCHEDULING head shared by chain default and venue override
 *(what the venue sells lives in `TemplateLine`s, never on the head).
 */
export interface TemplateShape {
  readonly daysOfWeek: readonly number[];
  readonly windowStartLocal: string;
  readonly windowEndLocal: string;
  /** Local 'HH:MM' (always ':00' for MVP — hour granularity is enforced at the API boundary). */
  readonly publishTimeLocal: string;
  /** AUTO = hourly cron auto-publishes; MANUAL = cron skips, venue publishes by hand. */
  readonly publishMode: PublishMode;
}

/**
 * The template a venue actually publishes from: the chain default unless
 * the venue opts out (`usesChainDefault = false`) AND has its own override. A
 * missing override defensively falls back to the chain default, so a venue can
 * never end up publishing nothing.
 *
 * Unconstrained generic on purpose: the rule only picks between the
 * two rows, so callers may pass any projection of the template row they need
 * (e.g. scheduling fields only) — the signature must not force head fields on
 * narrowed selects.
 */
export function resolveEffectiveTemplate<T>(
  chainDefault: T,
  venueOverride: T | null,
  usesChainDefault: boolean,
): T {
  if (!usesChainDefault && venueOverride !== null) {
    return venueOverride;
  }
  return chainDefault;
}

/**
 * The hourly auto-publish cron's catch-up gate: a template publishes once its
 * configured local hour has been reached (`<=`), not only exactly on it — so
 * a cron that missed a run (downtime, deploy) self-heals on the next tick
 * instead of skipping the day entirely. This predicate does NOT prevent
 * double-publish by itself; that's the job of the (venue,date) unique index
 * at the DB layer, since idempotency must survive retries/reruns regardless
 * of this gate.
 */
export function publishHourReached(publishTimeLocal: string, belgradeHourNow: number): boolean {
  const hour = Number(publishTimeLocal.slice(0, 2));
  return hour <= belgradeHourNow;
}

/** The hourly cron only auto-publishes AUTO templates; MANUAL waits for the venue's tap. */
export function autoPublishes(publishMode: PublishMode): boolean {
  return publishMode === 'AUTO';
}

/**
 * "Objavi danas" (one-tap daily correction): a venue may publish an
 * ad-hoc offer for TODAY even on a day its template skips — as long as the
 * day's pickup window has not ended yet (at/after windowEnd there is nothing
 * left to collect, and the auto-close deadline math would be nonsense).
 */
export function adHocPublishable(windowEndUtc: Date, now: Date): boolean {
  return now.getTime() < windowEndUtc.getTime();
}

export interface AdjustedOffer {
  readonly bagCountTotal: number;
  readonly bagCountRemaining: number;
  readonly status: DailyOfferStatus;
}

/**
 * A daily total may be lowered only down to the bags already spoken for today
 * (live reservations + collected + auto-closed + no-show — cancellations
 * released theirs): promised bags cannot be un-published. `0` stays allowed —
 * "danas ništa" is a CLOSE, not a shrink.
 */
export function adjustTotalAllowed(newTotal: number, committedCount: number): boolean {
  return newTotal === 0 || newTotal >= committedCount;
}

/** One template line: a category the venue sells, at its price, in its count. */
export interface TemplateLine {
  readonly category: BagCategory;
  readonly bagCount: number;
  readonly price: number;
}

export interface PlannedCategoryOffer {
  readonly date: string;
  readonly category: BagCategory;
  readonly bagCountTotal: number;
  readonly bagCountRemaining: number;
  readonly price: number;
  readonly windowStartUtc: Date;
  readonly windowEndUtc: Date;
  readonly status: 'PUBLISHED';
}

/**
 * The publishable DailyOffers a template produces for a date: one PER LINE
 *. The window comes from the single template head, so every category of
 * a venue shares one pickup window (the buyer comes once, staff packs once).
 * venueId/templateId are added by the caller: a chain-default template is
 * shared across venues, so its owner is NOT the publishing venue.
 */
export function plannedDailyOffers(
  head: { readonly windowStartLocal: string; readonly windowEndLocal: string },
  lines: readonly TemplateLine[],
  dateISO: string,
): PlannedCategoryOffer[] {
  const windowStartUtc = belgradeWindowToUtc(dateISO, head.windowStartLocal);
  const windowEndUtc = belgradeWindowToUtc(dateISO, head.windowEndLocal);
  return lines.map((line) => ({
    date: dateISO,
    category: line.category,
    bagCountTotal: line.bagCount,
    bagCountRemaining: line.bagCount,
    price: line.price,
    windowStartUtc,
    windowEndUtc,
    status: 'PUBLISHED',
  }));
}

/**
 * Reshape an offer's counts for a venue's daily tap. `committedCount` is the
 * number of bags spoken for today (live reservations + collected + auto-closed
 * + no-show — cancellations released theirs), counted from the reservation
 * rows — never derived from the counter delta `total − remaining`, because a
 * close zeroes both counters and would forget buyers who are still waiting
 * (close → reopen must keep honouring them), and a collected bag stays
 * consumed forever. Raising the total adds availability, lowering it never
 * drives remaining negative, and `newTotal = 0` is "danas ništa" → CLOSED.
 */
export function adjustOffer(committedCount: number, newTotal: number): AdjustedOffer {
  if (newTotal <= 0) {
    return { bagCountTotal: 0, bagCountRemaining: 0, status: 'CLOSED' };
  }
  return {
    bagCountTotal: newTotal,
    bagCountRemaining: Math.max(0, newTotal - committedCount),
    status: 'PUBLISHED',
  };
}
