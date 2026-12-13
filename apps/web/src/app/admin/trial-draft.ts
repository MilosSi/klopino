import type { ChainTrial } from '@so/contracts';
import { toISO } from '../../ui/calendar-shared';

/**
 * Pure draft/triple logic for the trial fieldset (`trial-fieldset.tsx`) — kept
 * in its own module (no component export) so Fast Refresh doesn't choke on a
 * file mixing a component with plain functions (same split as
 * `bag-fee-field.tsx` / `bag-fee-input.ts`).
 */

export type TrialMode = 'UNTIL' | 'DAYS' | 'NONE';

export interface TrialDraft {
  mode: TrialMode;
  /** 'YYYY-MM-DD' for UNTIL mode ('' = not picked yet). */
  until: string;
  /** Raw day-count input for DAYS mode. */
  days: string;
  startMode: ChainTrial['trialStartMode'];
}

/** Platform default: 99% of deals are a negotiated fixed date. */
export const INITIAL_TRIAL_DRAFT: TrialDraft = {
  mode: 'UNTIL',
  until: '',
  days: '30',
  startMode: 'FIRST_PUBLISH',
};

/**
 * Prefill from an existing chain trial config (the detail TrialDialog).
 * Every branch preserves the chain's stored `trialStartMode` (and, where
 * relevant, `trialDays`) — an admin who opens the dialog and saves with ZERO
 * edits must PATCH back the same config, never a silently-defaulted
 * FIRST_PUBLISH that produces a false CHAIN_TRIAL_CHANGE audit row.
 */
export function trialDraftFrom(trial: ChainTrial, now: number): TrialDraft {
  if (trial.trialUntil !== null && trial.trialUntil.getTime() > now) {
    return {
      mode: 'UNTIL',
      until: toISO(trial.trialUntil),
      days: trial.trialDays > 0 ? String(trial.trialDays) : INITIAL_TRIAL_DRAFT.days,
      startMode: trial.trialStartMode,
    };
  }
  if (trial.trialDays === 0) {
    return { ...INITIAL_TRIAL_DRAFT, mode: 'NONE', startMode: trial.trialStartMode };
  }
  return {
    mode: 'DAYS',
    until: '',
    days: String(trial.trialDays),
    startMode: trial.trialStartMode,
  };
}

export interface TrialTriple {
  trialDays: number;
  trialStartMode: ChainTrial['trialStartMode'];
  trialUntil: Date | null;
}

/**
 * The wire triple, or null while the draft is invalid for its mode. UNTIL
 * deliberately writes trialDays 0 so an expired fixed date can never silently
 * resurrect the 30-day default for later venues (contract refine mirrors this).
 */
export function toTrialTriple(draft: TrialDraft): TrialTriple | null {
  switch (draft.mode) {
    case 'UNTIL': {
      if (draft.until === '') return null;
      // Local midnight — admins think in Belgrade calendar days.
      const date = new Date(`${draft.until}T00:00:00`);
      return { trialDays: 0, trialStartMode: draft.startMode, trialUntil: date };
    }
    case 'DAYS': {
      const days = /^\d+$/.test(draft.days.trim()) ? Number(draft.days.trim()) : null;
      if (days === null || days < 1 || days > 365) return null;
      return { trialDays: days, trialStartMode: draft.startMode, trialUntil: null };
    }
    case 'NONE':
      return { trialDays: 0, trialStartMode: draft.startMode, trialUntil: null };
  }
}

/** DatePicker bounds shared with venue-trial-action: tomorrow … +2 years. */
export function trialDateBounds(now: Date): { min: string; max: string } {
  const min = new Date(now);
  min.setDate(min.getDate() + 1);
  const max = new Date(now);
  max.setFullYear(max.getFullYear() + 2);
  return { min: toISO(min), max: toISO(max) };
}
