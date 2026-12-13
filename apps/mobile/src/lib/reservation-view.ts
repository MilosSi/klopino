import type { BuyerReservationResponse, ReservationStatus } from '@so/contracts';
import { belgradeMonthKey } from './format';

/**
 * Pure display logic for the reservation "karta". Everything
 * here derives from API DATA (window instants, cancellableUntil, status) — the
 * business rules themselves live in @so/domain and are never recomputed on the
 * client.
 */

/**
 * Live countdown — "m:ss" under an hour, "h:mm:ss" from one
 * hour up (a window can be hours away; "176:30" reads as gibberish).
 */
export function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export type ReservationPhase = 'before' | 'open' | 'grace' | 'closing';

/**
 * Display phase of the pickup window: before it opens, open (live countdown),
 * grace (window over, confirm still allowed until the API collectableUntil),
 * closing (grace over too — the auto-close cron will settle the outcome).
 */
export function reservationPhase(
  reservation: BuyerReservationResponse,
  now: Date,
): ReservationPhase {
  if (now.getTime() < reservation.windowStartUtc.getTime()) return 'before';
  if (now.getTime() < reservation.windowEndUtc.getTime()) return 'open';
  // Past the window: confirmation stays possible until the API-provided
  // collectableUntil (windowEnd + 60min grace, S2); after that the auto-close
  // cron owns the outcome and the karta must stop looking alive.
  return now.getTime() < reservation.collectableUntil.getTime() ? 'grace' : 'closing';
}

/** Cancel is offered only while the API-provided deadline still holds. */
export function canCancel(reservation: BuyerReservationResponse, now: Date): boolean {
  return (
    reservation.status === 'RESERVED' && now.getTime() <= reservation.cancellableUntil.getTime()
  );
}

/**
 * Stars are offered only while unrated AND the API-provided rating deadline
 * holds (O14: the server sends rateableUntil solely for a CONFIRMED collection
 * inside its 48h window — the app never recomputes any of that).
 */
export function canRate(reservation: BuyerReservationResponse, now: Date): boolean {
  return (
    reservation.rating === null &&
    reservation.rateableUntil !== null &&
    now.getTime() <= reservation.rateableUntil.getTime()
  );
}

export interface SplitReservations {
  /** EVERY still-RESERVED reservation, soonest window first (O11 allows 2 per
   * venue + more across venues — none may hide in history). */
  active: BuyerReservationResponse[];
  /** Finished outcomes, newest WINDOW first — the rows display the window
   * date, and the wire order (createdAt) may interleave months, which would
   * split a month into duplicate groups. */
  history: BuyerReservationResponse[];
}

/** The Aktivna tab shows one karta + the other active ones as quiet rows. */
export function splitReservations(list: BuyerReservationResponse[]): SplitReservations {
  const active = list
    .filter((reservation) => reservation.status === 'RESERVED')
    .sort((a, b) => a.windowStartUtc.getTime() - b.windowStartUtc.getTime());
  const history = list
    .filter((reservation) => reservation.status !== 'RESERVED')
    .sort((a, b) => b.windowStartUtc.getTime() - a.windowStartUtc.getTime());
  return { active, history };
}

/** Display group behind the history filter chips (Preuzeto / Otkazano / Isteklo). */
export type StatusGroup = 'active' | 'collected' | 'cancelled' | 'expired';

export function statusGroup(status: ReservationStatus): StatusGroup {
  switch (status) {
    case 'RESERVED':
      return 'active';
    case 'COLLECTED':
      return 'collected';
    case 'CANCELLED_ON_TIME':
    case 'CANCELLED_LATE':
    case 'CANCELLED_BY_VENUE':
      return 'cancelled';
    case 'NO_SHOW':
    case 'AUTO_CLOSED':
      return 'expired';
    default: {
      const exhausted: never = status;
      return exhausted;
    }
  }
}

/** ≈0.8 kg of food per collected bag — a display convention
 * (47 kesa → ≈38 kg), an estimate label ("≈"), not billing math. */
const KG_PER_BAG = 0.8;

export interface HistorySummary {
  collectedCount: number;
  savedKg: number;
}

/** The two summary cards above the history list. */
export function historySummary(list: BuyerReservationResponse[]): HistorySummary {
  const collectedCount = list.filter((row) => row.status === 'COLLECTED').length;
  return { collectedCount, savedKg: Math.round(collectedCount * KG_PER_BAG) };
}

/** ≈2.5 kg CO₂ per kg of rescued food — a display estimate
 * (47 obroka → 38 kg → 95 kg CO₂), an "≈" label, not accounting. */
const CO2_PER_KG = 2.5;

/** Profil "Tvoj učinak": meals (server counter) → the two estimate figures. */
export function impactFromMeals(savedMeals: number): { savedKg: number; savedCo2Kg: number } {
  const savedKg = Math.round(savedMeals * KG_PER_BAG);
  return { savedKg, savedCo2Kg: Math.round(savedKg * CO2_PER_KG) };
}

export interface MonthGroup {
  /** Belgrade "YYYY-MM" — stable list key + "Ovaj mesec" comparison input. */
  monthKey: string;
  /** A row's instant inside the month, for rendering the section label. */
  monthDate: Date;
  rows: BuyerReservationResponse[];
}

/** History rows (already newest-first) → one section card per Belgrade month. */
export function groupByBelgradeMonth(list: BuyerReservationResponse[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const row of list) {
    const monthKey = belgradeMonthKey(row.windowStartUtc);
    const last = groups[groups.length - 1];
    if (last && last.monthKey === monthKey) {
      last.rows.push(row);
    } else {
      groups.push({ monthKey, monthDate: row.windowStartUtc, rows: [row] });
    }
  }
  return groups;
}
