import type { PriorityTokenResponse } from '@so/contracts';
import { earliestTokenExpiry, freeToken, tokenArmedAt } from './priority-tokens';

function token(over: Partial<PriorityTokenResponse>): PriorityTokenResponse {
  return {
    id: '019795b1-0000-7000-8000-00000000000a',
    source: 'LATE_VENUE_CANCEL',
    expiresAt: new Date('2026-08-15T10:00:00Z'),
    target: null,
    ...over,
  };
}
const VENUE = '019795b1-0000-7000-8000-0000000000b1';

describe('priority token view helpers (O13)', () => {
  it('freeToken: the first unaimed token, null when all are aimed or none exist', () => {
    const free = token({ id: '019795b1-0000-7000-8000-000000000001' });
    const aimed = token({ target: { venueId: VENUE, venueName: 'Pekara' } });
    expect(freeToken([aimed, free])).toBe(free);
    expect(freeToken([aimed])).toBeNull();
    expect(freeToken([])).toBeNull();
  });

  it('tokenArmedAt: finds the token aimed at THIS venue only', () => {
    const aimed = token({ target: { venueId: VENUE, venueName: 'Pekara' } });
    expect(tokenArmedAt([token({}), aimed], VENUE)).toBe(aimed);
    expect(tokenArmedAt([token({})], VENUE)).toBeNull();
  });

  it('earliestTokenExpiry: soonest across tokens, null on empty', () => {
    const soon = token({ expiresAt: new Date('2026-08-01T10:00:00Z') });
    const late = token({ expiresAt: new Date('2026-08-20T10:00:00Z') });
    expect(earliestTokenExpiry([late, soon])).toEqual(new Date('2026-08-01T10:00:00Z'));
    expect(earliestTokenExpiry([])).toBeNull();
  });
});
