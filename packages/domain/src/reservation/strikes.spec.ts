import { banExpiresAt, isBuyerBanned, reachesBanThreshold, strikeExpiresAt } from './strikes';

describe('strike expiry', () => {
  it('a strike expires 90 days after it is issued', () => {
    expect(strikeExpiresAt(new Date('2026-06-15T00:00:00Z'))).toEqual(
      new Date('2026-09-13T00:00:00Z'),
    );
  });
});

describe('ban', () => {
  it('two active strikes reach the ban threshold, one does not', () => {
    expect(reachesBanThreshold(2)).toBe(true);
    expect(reachesBanThreshold(1)).toBe(false);
  });

  it('a ban lasts 30 days', () => {
    expect(banExpiresAt(new Date('2026-06-15T00:00:00Z'))).toEqual(
      new Date('2026-07-15T00:00:00Z'),
    );
  });

  it('a buyer is banned until banExpiresAt, then auto-lifted', () => {
    const now = new Date('2026-06-20T00:00:00Z');
    expect(
      isBuyerBanned({ status: 'ACTIVE', banExpiresAt: new Date('2026-07-01T00:00:00Z') }, now),
    ).toBe(true);
    expect(
      isBuyerBanned({ status: 'ACTIVE', banExpiresAt: new Date('2026-06-10T00:00:00Z') }, now),
    ).toBe(false);
    expect(isBuyerBanned({ status: 'ACTIVE', banExpiresAt: null }, now)).toBe(false);
  });

  it('an admin ban without expiry (status BANNED, banExpiresAt null) is permanent', () => {
    const now = new Date('2026-06-20T00:00:00Z');
    expect(isBuyerBanned({ status: 'BANNED', banExpiresAt: null }, now)).toBe(true);
    // Far in the future the ban still holds — nothing auto-lifts it.
    expect(
      isBuyerBanned({ status: 'BANNED', banExpiresAt: null }, new Date('2036-01-01T00:00:00Z')),
    ).toBe(true);
  });

  it('an admin ban WITH expiry auto-lifts like a strike ban', () => {
    const now = new Date('2026-06-20T00:00:00Z');
    expect(
      isBuyerBanned({ status: 'BANNED', banExpiresAt: new Date('2026-07-01T00:00:00Z') }, now),
    ).toBe(true);
    expect(
      isBuyerBanned({ status: 'BANNED', banExpiresAt: new Date('2026-06-10T00:00:00Z') }, now),
    ).toBe(false);
  });
});
