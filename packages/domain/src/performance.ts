/**
 * Chain Performance („Performanse" — the V1.1 chain dashboard): pure benchmark
 * and alert math over per-venue window aggregates. Deterministic by design —
 * every alert is a reproducible function of counted outcomes, never a guess.
 * Thresholds are business constants: change here, the whole feature follows.
 */

import {
  deltaPct,
  HIGH_NO_SHOW_THRESHOLD,
  MIN_OUTCOMES_FOR_RATE,
  noShowRate,
  sellThroughRate,
  soldCount,
  terminalTotal,
  type OutcomeCounts,
} from './stats';

/** Window aggregates for one venue (already counted upstream, SQL-side). */
export interface VenueWindowAggregates extends OutcomeCounts {
  readonly published: number;
  readonly revenue: number;
}

export interface VenuePerformanceInput {
  readonly venueId: string;
  readonly current: VenueWindowAggregates;
  readonly previous: VenueWindowAggregates;
}

// ── Thresholds (configurable business constants, one place) ──────────────────

/** A venue enters rating/benchmarking only with at least this many published bags in the window. */
export const MIN_PUBLISHED_FOR_RATES = 10;
/** Danger: sell-through this many pp (or more) BELOW the chain average. */
export const SELL_THROUGH_BELOW_CHAIN_PP = 0.15;
/** Danger: sell-through fell this many pp (or more) vs the previous window. */
export const SELL_THROUGH_DROP_PP = 0.15;
/** Warning: revenue fell by this share (or more) vs the previous window. */
export const REVENUE_DROP_RATIO = 0.25;
/** Warning: published bags fell by this share (or more) vs the previous window. */
export const PUBLISHED_DROP_RATIO = 0.3;
/** Positive: the chain's best venue must lead the average by at least this to be celebrated. */
export const TOP_PERFORMER_MIN_ABOVE_PP = 0.05;
/** Status bands vs the chain average: ≥ −5pp EXCELLENT, ≥ −15pp AVERAGE, else NEEDS_ATTENTION. */
export const STATUS_EXCELLENT_MIN_DIFF_PP = -0.05;
export const STATUS_AVERAGE_MIN_DIFF_PP = -0.15;
// No-show alerting reuses the signal thresholds (HIGH_NO_SHOW_THRESHOLD,
// MIN_OUTCOMES_FOR_RATE) imported from ./stats — one definition, not two.

export const VENUE_PERFORMANCE_STATUSES = ['EXCELLENT', 'AVERAGE', 'NEEDS_ATTENTION'] as const;
export type VenuePerformanceStatus = (typeof VENUE_PERFORMANCE_STATUSES)[number];

// Array order IS the display priority: KIND_RANK below derives sort rank from index.
export const PERFORMANCE_ALERT_KINDS = [
  'SELL_THROUGH_BELOW_CHAIN',
  'SELL_THROUGH_DROP',
  'REVENUE_DROP',
  'PUBLISHED_DROP',
  'HIGH_NO_SHOW',
  'TOP_PERFORMER',
] as const;
export type PerformanceAlertKind = (typeof PERFORMANCE_ALERT_KINDS)[number];

export const PERFORMANCE_ALERT_SEVERITIES = ['danger', 'warning', 'positive'] as const;
export type PerformanceAlertSeverity = (typeof PERFORMANCE_ALERT_SEVERITIES)[number];

export interface PerformanceAlert {
  readonly kind: PerformanceAlertKind;
  readonly venueId: string;
  readonly severity: PerformanceAlertSeverity;
  /**
   * Primary magnitude: pp difference for the sell-through kinds, the relative
   * drop for money/volume kinds, the rate itself for HIGH_NO_SHOW.
   */
  readonly value: number;
  readonly current: number | null;
  /**
   * The comparison point `current` was measured against — meaning depends on `kind`:
   * - SELL_THROUGH_DROP / REVENUE_DROP / PUBLISHED_DROP: the previous-window value.
   * - SELL_THROUGH_BELOW_CHAIN / TOP_PERFORMER: the chain average for the window.
   * - HIGH_NO_SHOW: the alerting threshold itself (HIGH_NO_SHOW_THRESHOLD), not a measurement.
   */
  readonly baseline: number | null;
}

export interface VenueEvaluation {
  readonly venueId: string;
  readonly sellThroughRate: number | null;
  readonly previousSellThroughRate: number | null;
  readonly noShowRate: number | null;
  /** pp distance from the chain average; null = no benchmark (small sample or <2 eligible venues). */
  readonly diffFromChainPp: number | null;
  readonly status: VenuePerformanceStatus | null;
}

export interface ChainPerformanceEvaluation {
  readonly chainSellThrough: number | null;
  readonly venues: readonly VenueEvaluation[];
  readonly alerts: readonly PerformanceAlert[];
}

const SEVERITY_RANK: Record<PerformanceAlertSeverity, number> = {
  danger: 0,
  warning: 1,
  positive: 2,
};

const KIND_RANK: Record<PerformanceAlertKind, number> = Object.fromEntries(
  PERFORMANCE_ALERT_KINDS.map((kind, index) => [kind, index]),
) as Record<PerformanceAlertKind, number>;

/** Threshold comparisons happen in integer basis points so IEEE-754 dust can never flip a classification. */
const toBp = (value: number) => Math.round(value * 10_000);

function isEligible(window: VenueWindowAggregates): boolean {
  return window.published >= MIN_PUBLISHED_FOR_RATES;
}

/** Status band vs the chain average, decided in basis points (see `toBp`). */
function classify(diffPp: number): VenuePerformanceStatus {
  const bp = toBp(diffPp);
  if (bp >= toBp(STATUS_EXCELLENT_MIN_DIFF_PP)) return 'EXCELLENT';
  if (bp >= toBp(STATUS_AVERAGE_MIN_DIFF_PP)) return 'AVERAGE';
  return 'NEEDS_ATTENTION';
}

/**
 * Evaluate a chain's venues for one window pair (current + same-length
 * previous). The chain average is VOLUME-WEIGHTED (total sold / total
 * published), not a mean of per-venue rates — small venues cannot skew it.
 * Benchmark comparisons need ≥2 eligible venues: with one venue the average
 * IS the venue and the comparison is meaningless. A venue is never judged on
 * insufficient data — its status stays null instead of a misleading label.
 */
export function evaluateChainPerformance(
  inputs: readonly VenuePerformanceInput[],
): ChainPerformanceEvaluation {
  const totalSold = inputs.reduce((sum, entry) => sum + soldCount(entry.current), 0);
  const totalPublished = inputs.reduce((sum, entry) => sum + entry.current.published, 0);
  const chainSellThrough = sellThroughRate(totalSold, totalPublished);

  const eligible = inputs.filter((entry) => isEligible(entry.current));
  const benchmarkAvailable = chainSellThrough !== null && eligible.length >= 2;

  const alerts: PerformanceAlert[] = [];
  const venues: VenueEvaluation[] = [];
  // Rate + diff pairs collected while we already have both proven non-null —
  // lets TOP_PERFORMER pick a winner without re-deriving eligibility.
  const eligibleRates: { venueId: string; rate: number; diffPp: number }[] = [];

  for (const entry of inputs) {
    const sold = soldCount(entry.current);
    const prevSold = soldCount(entry.previous);
    const rate = sellThroughRate(sold, entry.current.published);
    const prevRate = sellThroughRate(prevSold, entry.previous.published);
    const currentNoShowRate = noShowRate(entry.current);
    const currentEligible = isEligible(entry.current);
    const bothEligible = currentEligible && isEligible(entry.previous);

    const diffFromChainPp =
      benchmarkAvailable && currentEligible && rate !== null && chainSellThrough !== null
        ? rate - chainSellThrough
        : null;

    if (diffFromChainPp !== null && rate !== null) {
      eligibleRates.push({ venueId: entry.venueId, rate, diffPp: diffFromChainPp });
    }

    const venueAlerts: PerformanceAlert[] = [];

    if (diffFromChainPp !== null && toBp(diffFromChainPp) <= toBp(-SELL_THROUGH_BELOW_CHAIN_PP)) {
      venueAlerts.push({
        kind: 'SELL_THROUGH_BELOW_CHAIN',
        venueId: entry.venueId,
        severity: 'danger',
        value: diffFromChainPp,
        current: rate,
        baseline: chainSellThrough,
      });
    }

    if (bothEligible && rate !== null && prevRate !== null) {
      if (toBp(rate - prevRate) <= toBp(-SELL_THROUGH_DROP_PP)) {
        venueAlerts.push({
          kind: 'SELL_THROUGH_DROP',
          venueId: entry.venueId,
          severity: 'danger',
          value: rate - prevRate,
          current: rate,
          baseline: prevRate,
        });
      }
      const revenueDelta = deltaPct(entry.current.revenue, entry.previous.revenue);
      if (revenueDelta !== null && toBp(revenueDelta) <= toBp(-REVENUE_DROP_RATIO)) {
        venueAlerts.push({
          kind: 'REVENUE_DROP',
          venueId: entry.venueId,
          severity: 'warning',
          value: revenueDelta,
          current: entry.current.revenue,
          baseline: entry.previous.revenue,
        });
      }
      const publishedDelta = deltaPct(entry.current.published, entry.previous.published);
      if (publishedDelta !== null && toBp(publishedDelta) <= toBp(-PUBLISHED_DROP_RATIO)) {
        venueAlerts.push({
          kind: 'PUBLISHED_DROP',
          venueId: entry.venueId,
          severity: 'warning',
          value: publishedDelta,
          current: entry.current.published,
          baseline: entry.previous.published,
        });
      }
    }

    const outcomes = terminalTotal(entry.current);
    if (
      currentNoShowRate !== null &&
      outcomes >= MIN_OUTCOMES_FOR_RATE &&
      toBp(currentNoShowRate) > toBp(HIGH_NO_SHOW_THRESHOLD)
    ) {
      venueAlerts.push({
        kind: 'HIGH_NO_SHOW',
        venueId: entry.venueId,
        severity: 'warning',
        value: currentNoShowRate,
        current: currentNoShowRate,
        baseline: HIGH_NO_SHOW_THRESHOLD,
      });
    }

    alerts.push(...venueAlerts);

    let status: VenuePerformanceStatus | null =
      diffFromChainPp !== null ? classify(diffFromChainPp) : null;
    if (venueAlerts.some((alert) => alert.severity === 'danger')) status = 'NEEDS_ATTENTION';

    venues.push({
      venueId: entry.venueId,
      sellThroughRate: rate,
      previousSellThroughRate: prevRate,
      noShowRate: currentNoShowRate,
      diffFromChainPp,
      status,
    });
  }

  let top: { venueId: string; rate: number; diffPp: number } | null = null;
  for (const item of eligibleRates) {
    if (
      top === null ||
      item.rate > top.rate ||
      (item.rate === top.rate && item.venueId < top.venueId)
    ) {
      top = item;
    }
  }
  if (
    top !== null &&
    chainSellThrough !== null &&
    toBp(top.diffPp) >= toBp(TOP_PERFORMER_MIN_ABOVE_PP)
  ) {
    alerts.push({
      kind: 'TOP_PERFORMER',
      venueId: top.venueId,
      severity: 'positive',
      value: top.diffPp,
      current: top.rate,
      baseline: chainSellThrough,
    });
  }

  alerts.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
      Math.abs(b.value) - Math.abs(a.value) ||
      a.venueId.localeCompare(b.venueId),
  );

  return { chainSellThrough, venues, alerts };
}
