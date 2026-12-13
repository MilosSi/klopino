import { describe, expect, it } from 'vitest';
import type { StaffListItem } from '@so/contracts';
import { filterStaff, sortStaff } from './staff-logic';

const item = (
  id: string,
  name: string,
  email: string,
  role: StaffListItem['role'],
  venues: Array<{ id: string; name: string }> = [],
): StaffListItem => ({ id, name, email, role, venues, avatarUrl: null, manageable: true });

const ANA = item('u1', 'Ana Anić', 'ana@x.test', 'VENUE_STAFF', [{ id: 'vA', name: 'Pekara A' }]);
const BOJAN = item('u2', 'Bojan Bojić', 'bojan@x.test', 'VENUE_OWNER', [
  { id: 'vA', name: 'Pekara A' },
  { id: 'vB', name: 'Pekara B' },
]);
const VESNA = item('u3', 'Vesna Vlasnik', 'vesna@x.test', 'CHAIN_OWNER');
const PERA = item('u4', 'Pera Perić', 'pera@x.test', 'VENUE_STAFF');

const ALL = [ANA, BOJAN, VESNA, PERA];

describe('filterStaff', () => {
  it('matches name or email, case-insensitively, trimmed', () => {
    expect(filterStaff(ALL, { query: '  aNa ', venueId: null, role: null })).toEqual([ANA]);
    expect(filterStaff(ALL, { query: 'BOJAN@', venueId: null, role: null })).toEqual([BOJAN]);
  });

  it('filters by assigned venue — accounts without that venue drop out', () => {
    expect(filterStaff(ALL, { query: '', venueId: 'vB', role: null })).toEqual([BOJAN]);
    // A chain owner has no assignments, so a venue filter excludes them.
    expect(filterStaff(ALL, { query: '', venueId: 'vA', role: null })).toEqual([ANA, BOJAN]);
  });

  it('filters by role and composes all three filters', () => {
    expect(filterStaff(ALL, { query: '', venueId: null, role: 'VENUE_STAFF' })).toEqual([
      ANA,
      PERA,
    ]);
    expect(filterStaff(ALL, { query: 'per', venueId: null, role: 'VENUE_STAFF' })).toEqual([PERA]);
    expect(filterStaff(ALL, { query: 'per', venueId: 'vA', role: 'VENUE_STAFF' })).toEqual([]);
  });

  it('no filters → everything, untouched', () => {
    expect(filterStaff(ALL, { query: '', venueId: null, role: null })).toEqual(ALL);
  });
});

describe('sortStaff', () => {
  it('sorts by name with locale comparison', () => {
    const sorted = sortStaff(ALL, 'name', false);
    expect(sorted.map((s) => s.id)).toEqual(['u1', 'u2', 'u4', 'u3']);
    expect(sortStaff(ALL, 'name', true).map((s) => s.id)).toEqual(['u3', 'u4', 'u2', 'u1']);
  });

  it('sorts by email', () => {
    expect(sortStaff(ALL, 'email', false).map((s) => s.email)).toEqual([
      'ana@x.test',
      'bojan@x.test',
      'pera@x.test',
      'vesna@x.test',
    ]);
  });

  it('sorts by role rank (owners before workers), name as tiebreak', () => {
    const sorted = sortStaff(ALL, 'role', false);
    expect(sorted.map((s) => s.id)).toEqual(['u3', 'u2', 'u1', 'u4']);
  });

  it('does not mutate the input', () => {
    const input = [...ALL];
    sortStaff(input, 'name', true);
    expect(input).toEqual(ALL);
  });
});
