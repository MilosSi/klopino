import { disputeDisplayCode, disputeStep, isDisputeResolved } from './dispute-view';

describe('disputeDisplayCode ("#SP-….")', () => {
  it('derives a short reference from the uuid tail (never a sequential id)', () => {
    expect(disputeDisplayCode('018f9a1e-0000-7000-8000-00000000ab3f')).toBe('SP-AB3F');
  });
});

describe('dispute timeline (Primljeno → U obradi → Rešeno)', () => {
  it('OPEN → received done, in-review active, resolved pending', () => {
    expect(disputeStep('OPEN')).toBe(1);
    expect(isDisputeResolved('OPEN')).toBe(false);
  });

  it('every resolution lands on the final step', () => {
    for (const status of ['AUTO_RESOLVED_BUYER', 'RESOLVED_BUYER', 'RESOLVED_VENUE'] as const) {
      expect(disputeStep(status)).toBe(2);
      expect(isDisputeResolved(status)).toBe(true);
    }
  });
});
