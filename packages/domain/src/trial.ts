// The trial silences BOTH fee types per venue. The per-venue
// truth is venues.trialEndsAt (null until the chain's start-mode trigger
// fires); these predicates are the ONLY places that read it for money.

import { belgradeDateISO } from './time';

/** True strictly before the end — the expiry instant itself is billable. */
export function inTrial(trialEndsAt: Date | null, at: Date): boolean {
  return trialEndsAt !== null && at.getTime() < trialEndsAt.getTime();
}

/** Trial end = start + N days in UTC milliseconds (a "day" is exactly 24h; DST shifts the local wall clock, never the length). */
export function trialEnd(start: Date, trialDays: number): Date {
  return new Date(start.getTime() + trialDays * 86_400_000);
}

/**
 * First calendar day ('YYYY-MM-DD') of the period AFTER 'YYYY-MM' — pure
 * number arithmetic, no Date/timezone involved.
 */
function nextPeriodFirstDay(period: string): string {
  const [y, m] = period.split('-').map(Number);
  if (
    y === undefined ||
    m === undefined ||
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    m < 1 ||
    m > 12
  ) {
    throw new Error(`Invalid period: "${period}"`);
  }
  const nextYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
}

/**
 * A trial COVERS a billing period when its end's BELGRADE CALENDAR DATE is
 * on/after the first day of the period AFTER `period` — i.e. the trial is
 * still running on every Belgrade calendar day inside `period` (the expiry
 * month itself is still charged in full — no pro-rata).
 *
 * This is deliberately a calendar-date comparison, not a UTC-instant one.
 * Admin-entered trial dates ("besplatno do 1.1.2027") are Belgrade calendar
 * days — `trial-draft.ts` sends local midnight of that day, which serializes
 * to a UTC instant BEFORE the UTC period boundary (e.g. 2026-12-31T23:00:00Z
 * for 1 Jan 2027 Belgrade, CET = UTC+1). Comparing that instant against the
 * UTC period-end instant (2027-01-01T00:00:00Z) would find it EARLIER and
 * wrongly bill December — the opposite of "nothing is paid until the trial
 * ends" for a deal that explicitly runs through 1 Jan. Comparing Belgrade
 * calendar dates instead reads "besplatno do 1.1.2027" the way a human wrote
 * it: free through the last Belgrade day before the period the date falls in.
 */
export function trialCoversPeriod(end: Date, period: string): boolean {
  return belgradeDateISO(end) >= nextPeriodFirstDay(period);
}

/**
 * MONTHLY_FEE is waived only for a period the trial FULLY covers; the month in
 * which the trial expires is charged in full (no pro-rata — simple and
 * predictable).
 *
 * Module-private: this is the STARTED-trial branch only —
 * every billing call site must go through `monthlyFeeWaivedFor`, which also
 * covers a venue whose trial has not started yet. Not exported so a call site
 * can't accidentally bypass the pending-trial rule by calling this directly.
 */
function monthlyFeeWaived(trialEndsAt: Date | null, period: string): boolean {
  return trialEndsAt !== null && trialCoversPeriod(trialEndsAt, period);
}

/**
 * Monthly fee for a venue whose trial has NOT started yet (both markers
 * null): waived while the CHAIN's trial covers the period — a fixed „free
 * until" date strictly outliving it, or any day-count trial still waiting for
 * the first publish. Rule: during a trial a venue pays
 * nothing; billing starts only when the trial ends.
 */
export function pendingTrialWaivesMonthlyFee(
  chain: { readonly trialDays: number; readonly trialUntil: Date | null },
  period: string,
): boolean {
  if (chain.trialUntil !== null && trialCoversPeriod(chain.trialUntil, period)) {
    return true;
  }
  return chain.trialDays > 0;
}

/**
 * The single predicate both billing call sites use: a venue whose trial has
 * not started yet (both markers null) defers to the CHAIN's trial config —
 * it has not earned anything, so nothing is billed while the chain is still
 * offering a trial. A venue whose trial has started (or been admin-set) keeps
 * the existing per-venue `monthlyFeeWaived` rule; the chain config is then
 * irrelevant (the venue's own trialEndsAt is authoritative).
 */
export function monthlyFeeWaivedFor(
  venue: { readonly trialEndsAt: Date | null; readonly trialStartedAt: Date | null },
  chain: { readonly trialDays: number; readonly trialUntil: Date | null },
  period: string,
): boolean {
  if (venue.trialEndsAt === null && venue.trialStartedAt === null) {
    return pendingTrialWaivesMonthlyFee(chain, period);
  }
  return monthlyFeeWaived(venue.trialEndsAt, period);
}

/**
 * The end instant for a trial STARTING now: a chain's negotiated fixed date
 * (trialUntil) wins while it is still in the future — „besplatno do 1.1.2027"
 * deals cover venues onboarded at ANY point before the date; once past, it is
 * inert and trialDays applies again.
 *
 * Product rule: a venue without a trial is billed from
 * its very first day — no exceptions. trialDays 0 with no future trialUntil
 * means NO trial at all, represented as `null` (never `now`): `inTrial(null,
 * at)` is false for EVERY `at`, including one earlier than `now` (an ad-hoc
 * publish or late cron can insert an offer whose bag day precedes the instant
 * that triggered this resolution — `end = now` would leak a false trial
 * window for such a bag; `null` cannot).
 */
export function resolveTrialEnd(
  config: { readonly trialDays: number; readonly trialUntil: Date | null },
  now: Date,
): Date | null {
  if (config.trialUntil !== null && config.trialUntil.getTime() > now.getTime()) {
    return config.trialUntil;
  }
  if (config.trialDays <= 0) {
    return null;
  }
  return trialEnd(now, config.trialDays);
}
