import { describe, expect, it } from 'vitest';
import { canAccessVenue, canAssignRole, type StaffContext } from './rbac';

const admin: StaffContext = { role: 'ADMIN' };
const chainOwner: StaffContext = { role: 'CHAIN_OWNER', chainId: 'chain-1' };
const venueOwner: StaffContext = {
  role: 'VENUE_OWNER',
  venueIds: ['venue-1', 'venue-2'],
};
const venueStaff: StaffContext = { role: 'VENUE_STAFF', venueIds: ['venue-1'] };

const venueInChain = { id: 'venue-1', chainId: 'chain-1' };
const venueOtherChain = { id: 'venue-9', chainId: 'chain-2' };

describe('canAccessVenue', () => {
  it('ADMIN reaches every venue regardless of chain', () => {
    expect(canAccessVenue(admin, venueInChain)).toBe(true);
    expect(canAccessVenue(admin, venueOtherChain)).toBe(true);
  });

  it('CHAIN_OWNER reaches every venue in their own chain, none in another', () => {
    expect(canAccessVenue(chainOwner, venueInChain)).toBe(true);
    expect(canAccessVenue(chainOwner, venueOtherChain)).toBe(false);
  });

  it('venue-scoped roles reach only their assigned venues', () => {
    expect(canAccessVenue(venueOwner, venueInChain)).toBe(true);
    expect(canAccessVenue(venueOwner, { id: 'venue-3', chainId: 'chain-1' })).toBe(false);
    expect(canAccessVenue(venueStaff, venueInChain)).toBe(true);
    expect(canAccessVenue(venueStaff, { id: 'venue-2', chainId: 'chain-1' })).toBe(false);
  });
});

describe('canAssignRole (no privilege escalation)', () => {
  // scope helpers
  const scopeInChain = { chainId: 'chain-1', venueId: 'venue-1' };
  const scopeOtherChain = { chainId: 'chain-2', venueId: 'venue-9' };
  const scopeChainOnly = { chainId: 'chain-1' };

  it('ADMIN can assign any role in any scope', () => {
    expect(canAssignRole(admin, 'ADMIN', scopeInChain)).toBe(true);
    expect(canAssignRole(admin, 'CHAIN_OWNER', scopeInChain)).toBe(true);
    expect(canAssignRole(admin, 'CHAIN_OWNER', scopeOtherChain)).toBe(true);
    expect(canAssignRole(admin, 'VENUE_OWNER', scopeInChain)).toBe(true);
    expect(canAssignRole(admin, 'VENUE_STAFF', scopeInChain)).toBe(true);
  });

  it('CHAIN_OWNER assigns CHAIN_OWNER within own chain, not other chain', () => {
    expect(canAssignRole(chainOwner, 'CHAIN_OWNER', scopeChainOnly)).toBe(true);
    expect(canAssignRole(chainOwner, 'CHAIN_OWNER', scopeInChain)).toBe(true);
    expect(canAssignRole(chainOwner, 'CHAIN_OWNER', scopeOtherChain)).toBe(false);
  });

  it('CHAIN_OWNER assigns owner/staff anywhere in their chain', () => {
    expect(canAssignRole(chainOwner, 'VENUE_OWNER', scopeInChain)).toBe(true);
    expect(canAssignRole(chainOwner, 'VENUE_STAFF', scopeInChain)).toBe(true);
    // ...but not in another chain
    expect(canAssignRole(chainOwner, 'VENUE_STAFF', scopeOtherChain)).toBe(false);
  });

  it('CHAIN_OWNER cannot mint ADMIN — ADMIN only', () => {
    expect(canAssignRole(chainOwner, 'ADMIN', scopeInChain)).toBe(false);
  });

  it('VENUE_OWNER assigns owner/staff only for their own venues', () => {
    expect(canAssignRole(venueOwner, 'VENUE_STAFF', scopeInChain)).toBe(true);
    expect(
      canAssignRole(venueOwner, 'VENUE_OWNER', { chainId: 'chain-1', venueId: 'venue-3' }),
    ).toBe(false);
    // scope without venueId is rejected
    expect(canAssignRole(venueOwner, 'VENUE_STAFF', scopeChainOnly)).toBe(false);
  });

  it('VENUE_OWNER cannot mint ADMIN or CHAIN_OWNER', () => {
    expect(canAssignRole(venueOwner, 'ADMIN', scopeInChain)).toBe(false);
    expect(canAssignRole(venueOwner, 'CHAIN_OWNER', scopeInChain)).toBe(false);
  });

  it('VENUE_STAFF cannot assign any role', () => {
    expect(canAssignRole(venueStaff, 'VENUE_STAFF', scopeInChain)).toBe(false);
    expect(canAssignRole(venueStaff, 'VENUE_OWNER', scopeInChain)).toBe(false);
    expect(canAssignRole(venueStaff, 'CHAIN_OWNER', scopeInChain)).toBe(false);
    expect(canAssignRole(venueStaff, 'ADMIN', scopeInChain)).toBe(false);
  });
});
