import { belgradeHour, belgradeWindowToUtc } from './time';

// Windows are entered in local Europe/Belgrade time and stored as UTC. The
// conversion must follow DST — these UTC expectations are hardcoded.
describe('belgradeWindowToUtc', () => {
  it('summer (CEST, +2): 19:30 Belgrade → 17:30 UTC', () => {
    expect(belgradeWindowToUtc('2026-07-15', '19:30')).toEqual(
      new Date('2026-07-15T17:30:00.000Z'),
    );
  });

  it('winter (CET, +1): 19:30 Belgrade → 18:30 UTC', () => {
    expect(belgradeWindowToUtc('2026-01-15', '19:30')).toEqual(
      new Date('2026-01-15T18:30:00.000Z'),
    );
  });

  it('day before spring-forward uses the winter offset (+1)', () => {
    // DST 2026 starts on the last Sunday of March = 2026-03-29
    expect(belgradeWindowToUtc('2026-03-28', '12:00')).toEqual(
      new Date('2026-03-28T11:00:00.000Z'),
    );
  });

  it('day after spring-forward uses the summer offset (+2)', () => {
    expect(belgradeWindowToUtc('2026-03-30', '12:00')).toEqual(
      new Date('2026-03-30T10:00:00.000Z'),
    );
  });
});

// The hourly auto-publish cron needs "what Belgrade wall-clock hour is it
// right now" to gate template publishing (publishHourReached in offer.ts).
describe('belgradeHour', () => {
  it('winter (CET, +1): 09:30 UTC → 10 local', () => {
    expect(belgradeHour(new Date('2026-01-15T09:30:00Z'))).toBe(10);
  });

  it('summer (CEST, +2): 09:30 UTC → 11 local', () => {
    expect(belgradeHour(new Date('2026-07-15T09:30:00Z'))).toBe(11);
  });

  it('DST spring-forward: 01:30 UTC → 03 local (02:xx local doesn’t exist)', () => {
    // Europe DST 2026 starts 2026-03-29, local clocks jump 02:00 → 03:00.
    expect(belgradeHour(new Date('2026-03-29T01:30:00Z'))).toBe(3);
  });

  it('DST fall-back: the repeated local hour maps twice from two different UTC instants', () => {
    // Europe DST 2026 ends 2026-10-25, local clocks fall 03:00 → 02:00, so
    // local 02:xx happens twice. Both 00:30Z and 01:30Z read back as local 2 —
    // harmless for the hourly cron since the (venue,date) unique index already
    // prevents a double-publish regardless of which pass matches.
    expect(belgradeHour(new Date('2026-10-25T00:30:00Z'))).toBe(2);
    expect(belgradeHour(new Date('2026-10-25T01:30:00Z'))).toBe(2);
  });

  it('midnight boundary: 23:xx and 00:xx local', () => {
    // Winter (CET +1): 22:30 UTC → 23:30 local.
    expect(belgradeHour(new Date('2026-01-15T22:30:00Z'))).toBe(23);
    // Winter (CET +1): 23:30 UTC → 00:30 local, next calendar day.
    expect(belgradeHour(new Date('2026-01-15T23:30:00Z'))).toBe(0);
  });
});
