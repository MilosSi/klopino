import { DISPUTE_STATUSES } from './enums';
import {
  disputeDisplayCode,
  PROVEN_FALSE_DISPUTE_STATUSES,
  TERMINATION_PROVEN_FALSE_DISPUTES,
} from './dispute';

describe('disputeDisplayCode', () => {
  it('derives the short human reference from the UUID tail, uppercased', () => {
    expect(disputeDisplayCode('018f9a1e-0000-7000-8000-00000000ab3f')).toBe('SP-AB3F');
  });

  it('keeps digits and already-uppercase characters as-is', () => {
    expect(disputeDisplayCode('018f9a1e-0000-7000-8000-0000000012CD')).toBe('SP-12CD');
  });
});

describe('PROVEN_FALSE_DISPUTE_STATUSES', () => {
  it('counts auto-resolved + admin-resolved in the buyer favour (the contractual counter)', () => {
    expect([...PROVEN_FALSE_DISPUTE_STATUSES]).toEqual(['AUTO_RESOLVED_BUYER', 'RESOLVED_BUYER']);
  });

  it('is a subset of the dispute status enum', () => {
    for (const status of PROVEN_FALSE_DISPUTE_STATUSES) {
      expect(DISPUTE_STATUSES).toContain(status);
    }
  });
});

describe('TERMINATION_PROVEN_FALSE_DISPUTES', () => {
  it('is two proven false no-shows', () => {
    expect(TERMINATION_PROVEN_FALSE_DISPUTES).toBe(2);
  });
});
