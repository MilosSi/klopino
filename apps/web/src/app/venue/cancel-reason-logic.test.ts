import { cancelReasonRequiresNote, VENUE_CANCEL_REASONS } from '@so/contracts';
import { describe, expect, it } from 'vitest';
import { buildCancelRequest, isCancelDraftValid } from './cancel-reason-logic';

describe('isCancelDraftValid', () => {
  it('needs no note for any reason where cancelReasonRequiresNote is false', () => {
    for (const reason of VENUE_CANCEL_REASONS) {
      if (cancelReasonRequiresNote(reason)) continue;
      expect(isCancelDraftValid({ reason, note: '' })).toBe(true);
    }
  });

  it('requires a non-empty note exactly when cancelReasonRequiresNote is true (OTHER)', () => {
    expect(cancelReasonRequiresNote('OTHER')).toBe(true);
    expect(isCancelDraftValid({ reason: 'OTHER', note: '' })).toBe(false);
  });

  it('rejects a whitespace-only note for OTHER', () => {
    expect(isCancelDraftValid({ reason: 'OTHER', note: '   ' })).toBe(false);
  });

  it('accepts a real note for OTHER', () => {
    expect(isCancelDraftValid({ reason: 'OTHER', note: 'Radnik je pogrešio unos.' })).toBe(true);
  });

  it('rejects a note over 500 characters for OTHER', () => {
    expect(isCancelDraftValid({ reason: 'OTHER', note: 'a'.repeat(501) })).toBe(false);
  });

  it('accepts a note of exactly 500 characters for OTHER', () => {
    expect(isCancelDraftValid({ reason: 'OTHER', note: 'a'.repeat(500) })).toBe(true);
  });
});

describe('buildCancelRequest', () => {
  it('omits note (not empty string) for a reason that does not require one', () => {
    expect(buildCancelRequest({ reason: 'SOLD_OUT_OFFLINE', note: '' })).toEqual({
      reason: 'SOLD_OUT_OFFLINE',
    });
  });

  it('drops a stray note typed against a non-OTHER reason — only OTHER carries a note', () => {
    expect(buildCancelRequest({ reason: 'VENUE_CLOSED', note: 'ignored text' })).toEqual({
      reason: 'VENUE_CLOSED',
    });
  });

  it('trims and includes the note for OTHER', () => {
    expect(buildCancelRequest({ reason: 'OTHER', note: '  Pogrešan unos.  ' })).toEqual({
      reason: 'OTHER',
      note: 'Pogrešan unos.',
    });
  });
});
