import type { ChainTrial } from '@so/contracts';
import { describe, expect, it } from 'vitest';
import { toISO } from '../../ui/calendar-shared';
import { INITIAL_TRIAL_DRAFT, toTrialTriple, trialDraftFrom, type TrialDraft } from './trial-draft';

// Local wall-clock midnight — trialDraftFrom/toTrialTriple both reason in the
// admin's local calendar day, never UTC (same convention as toTrialTriple's
// own `${draft.until}T00:00:00` construction).
const NOW = new Date('2026-08-24T00:00:00').getTime();

describe('toTrialTriple', () => {
  const draft = (patch: Partial<TrialDraft>): TrialDraft => ({
    ...INITIAL_TRIAL_DRAFT,
    ...patch,
  });

  it('UNTIL: an empty date is invalid; a picked date writes trialDays 0', () => {
    expect(toTrialTriple(draft({ mode: 'UNTIL', until: '' }))).toBeNull();
    expect(toTrialTriple(draft({ mode: 'UNTIL', until: '2027-06-01' }))).toEqual({
      trialDays: 0,
      trialStartMode: 'FIRST_PUBLISH',
      trialUntil: new Date('2027-06-01T00:00:00'),
    });
  });

  it('DAYS: "0" and "366" are out of range → null', () => {
    expect(toTrialTriple(draft({ mode: 'DAYS', days: '0' }))).toBeNull();
    expect(toTrialTriple(draft({ mode: 'DAYS', days: '366' }))).toBeNull();
  });

  it('DAYS: an empty or non-numeric string is invalid → null', () => {
    expect(toTrialTriple(draft({ mode: 'DAYS', days: '' }))).toBeNull();
    expect(toTrialTriple(draft({ mode: 'DAYS', days: 'abc' }))).toBeNull();
  });

  it('DAYS: a trimmed valid count parses (" 60 " → 60)', () => {
    expect(toTrialTriple(draft({ mode: 'DAYS', days: ' 60 ', startMode: 'ACTIVATION' }))).toEqual({
      trialDays: 60,
      trialStartMode: 'ACTIVATION',
      trialUntil: null,
    });
  });

  it('DAYS: the 1..365 boundary is inclusive', () => {
    expect(toTrialTriple(draft({ mode: 'DAYS', days: '1' }))?.trialDays).toBe(1);
    expect(toTrialTriple(draft({ mode: 'DAYS', days: '365' }))?.trialDays).toBe(365);
  });

  it('NONE: always the zero triple, but preserves startMode', () => {
    expect(toTrialTriple(draft({ mode: 'NONE', startMode: 'ACTIVATION' }))).toEqual({
      trialDays: 0,
      trialStartMode: 'ACTIVATION',
      trialUntil: null,
    });
  });
});

describe('trialDraftFrom', () => {
  const trial = (patch: Partial<ChainTrial>): ChainTrial => ({
    trialDays: 30,
    trialStartMode: 'FIRST_PUBLISH',
    trialUntil: null,
    ...patch,
  });

  it('a future trialUntil → UNTIL mode, preserving trialStartMode (no false audit diff)', () => {
    const future = new Date(NOW + 90 * 86_400_000);
    const draft = trialDraftFrom(trial({ trialUntil: future, trialStartMode: 'ACTIVATION' }), NOW);
    expect(draft.mode).toBe('UNTIL');
    expect(draft.until).toBe(toISO(future));
    expect(draft.startMode).toBe('ACTIVATION');
  });

  it('a future trialUntil also preserves a nonzero trialDays for the DAYS field underneath', () => {
    const future = new Date(NOW + 90 * 86_400_000);
    const draft = trialDraftFrom(trial({ trialUntil: future, trialDays: 45 }), NOW);
    expect(draft.mode).toBe('UNTIL');
    expect(draft.days).toBe('45');
  });

  it('a future trialUntil with trialDays 0 falls back to the platform default day count', () => {
    const future = new Date(NOW + 90 * 86_400_000);
    const draft = trialDraftFrom(trial({ trialUntil: future, trialDays: 0 }), NOW);
    expect(draft.mode).toBe('UNTIL');
    expect(draft.days).toBe(INITIAL_TRIAL_DRAFT.days);
  });

  it('trialUntil exactly AT now is NOT future — falls through to the days/none branch', () => {
    const draft = trialDraftFrom(
      trial({ trialUntil: new Date(NOW), trialDays: 14, trialStartMode: 'ACTIVATION' }),
      NOW,
    );
    expect(draft.mode).toBe('DAYS');
    expect(draft.days).toBe('14');
    expect(draft.startMode).toBe('ACTIVATION');
  });

  it('a past trialUntil falls through to the days/none branch too', () => {
    const past = new Date(NOW - 86_400_000);
    const draft = trialDraftFrom(trial({ trialUntil: past, trialDays: 14 }), NOW);
    expect(draft.mode).toBe('DAYS');
    expect(draft.days).toBe('14');
  });

  it('null trialUntil + trialDays 0 → NONE mode, preserving trialStartMode', () => {
    const draft = trialDraftFrom(
      trial({ trialUntil: null, trialDays: 0, trialStartMode: 'ACTIVATION' }),
      NOW,
    );
    expect(draft.mode).toBe('NONE');
    expect(draft.startMode).toBe('ACTIVATION');
  });

  it('null trialUntil + a nonzero trialDays → DAYS mode, preserving both trialDays and trialStartMode', () => {
    const draft = trialDraftFrom(
      trial({ trialUntil: null, trialDays: 45, trialStartMode: 'ACTIVATION' }),
      NOW,
    );
    expect(draft.mode).toBe('DAYS');
    expect(draft.days).toBe('45');
    expect(draft.startMode).toBe('ACTIVATION');
  });
});
