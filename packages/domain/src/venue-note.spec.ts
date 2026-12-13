import { describe, expect, it } from 'vitest';
import type { StaffContext } from './rbac';
import { canCreateNote, canDeleteNote, canEditNote, isNoteDateWritable } from './venue-note';

const admin: StaffContext = { role: 'ADMIN' };
const chainOwner: StaffContext = { role: 'CHAIN_OWNER', chainId: 'chain-1' };
const otherChainOwner: StaffContext = { role: 'CHAIN_OWNER', chainId: 'chain-2' };
const venueOwner: StaffContext = { role: 'VENUE_OWNER', venueIds: ['venue-1'] };
const venueStaff: StaffContext = { role: 'VENUE_STAFF', venueIds: ['venue-1'] };

const ownNote = { authorId: 'user-1', chainId: 'chain-1' };
const foreignNote = { authorId: 'user-9', chainId: 'chain-1' };

describe('canCreateNote', () => {
  it('owner-type roles may author notes', () => {
    expect(canCreateNote(chainOwner)).toBe(true);
    expect(canCreateNote(venueOwner)).toBe(true);
  });

  it('staff and admin may not (one-way, downward; admin is out of MVP scope)', () => {
    expect(canCreateNote(venueStaff)).toBe(false);
    expect(canCreateNote(admin)).toBe(false);
  });
});

describe('canEditNote', () => {
  it('only the author edits their own note', () => {
    expect(canEditNote('user-1', venueOwner, ownNote)).toBe(true);
    expect(canEditNote('user-1', chainOwner, ownNote)).toBe(true);
    expect(canEditNote('user-2', venueOwner, ownNote)).toBe(false);
  });

  it('a chain owner does NOT edit someone else’s note (delete only)', () => {
    expect(canEditNote('user-2', chainOwner, foreignNote)).toBe(false);
  });

  it('admin never edits, even their "own" note (admin is out of MVP)', () => {
    expect(canEditNote('user-1', admin, ownNote)).toBe(false);
  });
});

describe('canDeleteNote', () => {
  it('the author deletes their own note', () => {
    expect(canDeleteNote('user-1', venueOwner, ownNote)).toBe(true);
  });

  it('a chain owner deletes any note in their own chain, none in another', () => {
    expect(canDeleteNote('user-2', chainOwner, foreignNote)).toBe(true);
    expect(canDeleteNote('user-2', otherChainOwner, foreignNote)).toBe(false);
  });

  it('a venue owner never touches someone else’s note', () => {
    expect(canDeleteNote('user-2', venueOwner, foreignNote)).toBe(false);
  });

  it('staff delete nothing, even their "own" (they cannot author anyway)', () => {
    expect(canDeleteNote('user-1', venueStaff, ownNote)).toBe(false);
  });

  it('admin deletes nothing, even their "own" note (admin is out of MVP)', () => {
    expect(canDeleteNote('user-1', admin, ownNote)).toBe(false);
  });
});

describe('isNoteDateWritable (Belgrade calendar day)', () => {
  // 2026-07-07 10:00 Belgrade summer (CEST = UTC+2) → 08:00Z
  const now = new Date('2026-07-07T08:00:00Z');

  it('today and future are writable, the past is not', () => {
    expect(isNoteDateWritable('2026-07-07', now)).toBe(true);
    expect(isNoteDateWritable('2026-07-08', now)).toBe(true);
    expect(isNoteDateWritable('2026-07-06', now)).toBe(false);
  });

  it('uses the Belgrade day, not the UTC day (23:30Z is already tomorrow in Belgrade)', () => {
    const lateUtc = new Date('2026-07-07T23:30:00Z'); // 2026-07-08 01:30 in Belgrade
    expect(isNoteDateWritable('2026-07-07', lateUtc)).toBe(false);
    expect(isNoteDateWritable('2026-07-08', lateUtc)).toBe(true);
  });

  it('DST transition day (2026-03-29, CET→CEST) still resolves the local day', () => {
    const dstMorning = new Date('2026-03-29T01:30:00Z'); // 03:30 CEST in Belgrade
    expect(isNoteDateWritable('2026-03-29', dstMorning)).toBe(true);
    expect(isNoteDateWritable('2026-03-28', dstMorning)).toBe(false);
  });

  it('winter Belgrade day (CET = UTC+1): 23:30Z is already tomorrow in Belgrade', () => {
    const winterLate = new Date('2026-01-15T23:30:00Z'); // 2026-01-16 00:30 in Belgrade
    expect(isNoteDateWritable('2026-01-15', winterLate)).toBe(false);
    expect(isNoteDateWritable('2026-01-16', winterLate)).toBe(true);
  });

  it('throws on malformed date input instead of silently comparing', () => {
    expect(() => isNoteDateWritable('2026-7-7', now)).toThrow();
    expect(() => isNoteDateWritable('garbage', now)).toThrow();
  });
});
