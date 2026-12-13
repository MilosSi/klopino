import { TRIAL_START_MODES } from './enums';
import {
  inTrial,
  monthlyFeeWaivedFor,
  pendingTrialWaivesMonthlyFee,
  resolveTrialEnd,
  trialCoversPeriod,
  trialEnd,
} from './trial';

// `monthlyFeeWaived` is module-private (2026-08-25 review) — every call site
// goes through `monthlyFeeWaivedFor`. Exercise its STARTED-trial branch here
// via a venue with a non-null trialStartedAt (the chain config is then
// irrelevant, so a fixed no-trial chain isolates exactly that branch).
const STARTED = new Date('2025-01-01T00:00:00Z');
const NO_CHAIN_TRIAL = { trialDays: 0, trialUntil: null };
function startedMonthlyFeeWaived(trialEndsAt: Date | null, period: string): boolean {
  return monthlyFeeWaivedFor({ trialEndsAt, trialStartedAt: STARTED }, NO_CHAIN_TRIAL, period);
}

describe('TRIAL_START_MODES', () => {
  it('is the locked pair, FIRST_PUBLISH first (the default)', () => {
    expect(TRIAL_START_MODES).toEqual(['FIRST_PUBLISH', 'ACTIVATION']);
  });
});

describe('inTrial (boundary: trial ends AT trialEndsAt — that instant is billable)', () => {
  const end = new Date('2026-09-04T10:00:00.000Z');
  it('true strictly before the end', () => {
    expect(inTrial(end, new Date('2026-09-04T09:59:59.999Z'))).toBe(true);
  });
  it('false exactly at the end and after', () => {
    expect(inTrial(end, end)).toBe(false);
    expect(inTrial(end, new Date('2026-09-04T10:00:00.001Z'))).toBe(false);
  });
  it('false when trial never started (null)', () => {
    expect(inTrial(null, new Date('2026-09-04T00:00:00Z'))).toBe(false);
  });
});

describe('trialEnd (start + days, UTC ms arithmetic — DST does not stretch or shrink it)', () => {
  it('adds exactly N days across the EU DST fall-back', () => {
    // 2026-10-25 is the fall-back Sunday; 30 UTC days stay 30 UTC days.
    expect(trialEnd(new Date('2026-10-01T10:00:00.000Z'), 30).toISOString()).toBe(
      '2026-10-31T10:00:00.000Z',
    );
  });
});

describe('monthlyFeeWaived (a month fully inside trial is free; the expiry month is charged in full)', () => {
  it('waives a period that ends before the trial does', () => {
    expect(startedMonthlyFeeWaived(new Date('2026-10-15T00:00:00Z'), '2026-09')).toBe(true);
  });
  it('charges the period in which the trial expires (mid-month expiry → full charge)', () => {
    expect(startedMonthlyFeeWaived(new Date('2026-09-15T00:00:00Z'), '2026-09')).toBe(false);
  });
  it('charges every period after expiry and any venue without a trial', () => {
    expect(startedMonthlyFeeWaived(new Date('2026-08-02T00:00:00Z'), '2026-09')).toBe(false);
    expect(startedMonthlyFeeWaived(null, '2026-09')).toBe(false);
  });
  // 2026-08-25 fix: the boundary is the trial end's BELGRADE CALENDAR DATE,
  // not a UTC instant — see trialCoversPeriod's doc comment for why (admin
  // "besplatno do 1.1.2027" dates are Belgrade local midnight, which is a UTC
  // instant BEFORE the UTC period boundary; a UTC-instant compare would
  // wrongly bill December for that exact deal).
  it('boundary: end = Belgrade midnight 1 Jan, sent as 2026-12-31T23:00:00Z (CET, UTC+1) — December waived, January billed', () => {
    const end = new Date('2026-12-31T23:00:00.000Z');
    expect(startedMonthlyFeeWaived(end, '2026-12')).toBe(true);
    expect(startedMonthlyFeeWaived(end, '2027-01')).toBe(false);
  });
  it('boundary: end = 2027-01-01T00:00:00Z (also Belgrade 1 Jan, CET) — same as Belgrade midnight above', () => {
    const end = new Date('2027-01-01T00:00:00.000Z');
    expect(startedMonthlyFeeWaived(end, '2026-12')).toBe(true);
    expect(startedMonthlyFeeWaived(end, '2027-01')).toBe(false);
  });
  it('boundary: end = 2026-12-31T22:59:59Z — Belgrade 23:59:59 on 31 Dec, one second short of the new day — December is billed (trial ended WITHIN December)', () => {
    expect(startedMonthlyFeeWaived(new Date('2026-12-31T22:59:59.000Z'), '2026-12')).toBe(false);
  });
  it('boundary across the EU DST spring-forward: end = 2027-06-30T22:00:00Z is Belgrade midnight 1 Jul (CEST, UTC+2) — June waived', () => {
    expect(startedMonthlyFeeWaived(new Date('2027-06-30T22:00:00.000Z'), '2027-06')).toBe(true);
  });
  it('boundary: a day-count trial ending mid-day 2027-01-01T08:00Z (Belgrade 1 Jan) — December waived, January billed', () => {
    const end = new Date('2027-01-01T08:00:00.000Z');
    expect(startedMonthlyFeeWaived(end, '2026-12')).toBe(true);
    expect(startedMonthlyFeeWaived(end, '2027-01')).toBe(false);
  });
});

describe("resolveTrialEnd (a chain's negotiated fixed date wins while it is still in the future)", () => {
  const now = new Date('2026-08-05T12:00:00.000Z');
  it('future trialUntil wins over days', () => {
    const until = new Date('2027-01-01T00:00:00.000Z');
    expect(resolveTrialEnd({ trialDays: 30, trialUntil: until }, now)).toEqual(until);
  });
  it('past trialUntil is inert — falls back to now + days', () => {
    expect(
      resolveTrialEnd({ trialDays: 30, trialUntil: new Date('2026-08-01T00:00:00Z') }, now),
    ).toEqual(new Date('2026-09-04T12:00:00.000Z'));
  });
  it('null trialUntil falls back to now + days', () => {
    expect(resolveTrialEnd({ trialDays: 30, trialUntil: null }, now)).toEqual(
      new Date('2026-09-04T12:00:00.000Z'),
    );
  });
  it('trialDays 0 with no future date → null (no trial: billed from day one)', () => {
    const end = resolveTrialEnd({ trialDays: 0, trialUntil: null }, now);
    expect(end).toBeNull();
    expect(inTrial(end, now)).toBe(false);
  });
  it('trialDays 0 with a PAST trialUntil → still null (the expired fixed date is as inert as null)', () => {
    const end = resolveTrialEnd(
      { trialDays: 0, trialUntil: new Date('2026-08-01T00:00:00Z') },
      now,
    );
    expect(end).toBeNull();
    expect(inTrial(end, now)).toBe(false);
  });
  it('trialDays 0 with a FUTURE trialUntil → the negotiated date wins (UNTIL-mode production config: the contract refine requires trialDays 0 whenever trialUntil is set, so this is the REAL shape every negotiated-date chain sends). Branch order matters: if the trialDays<=0→null check were ever hoisted above the trialUntil check, this would wrongly return null instead of `until` — a real "besplatno do {datum}" chain would be billed from day one.', () => {
    const until = new Date('2027-01-01T00:00:00.000Z');
    expect(resolveTrialEnd({ trialDays: 0, trialUntil: until }, now)).toEqual(until);
  });
  it('trialDays 0, no trial: inTrial is false even for a bagAt strictly BEFORE now (the publish-lag leak)', () => {
    // This is the exact shape of the bug: an ad-hoc publish (or a late cron)
    // can insert an offer whose windowStartUtc (bagAt) is earlier than the
    // instant that triggers trial resolution. With trialDays=0 the venue has
    // NO trial at all, so inTrial must stay false regardless of how bagAt
    // relates to `now` — never true just because bagAt < the trigger instant.
    const end = resolveTrialEnd({ trialDays: 0, trialUntil: null }, now);
    const bagAt = new Date(now.getTime() - 60 * 60 * 1000); // 1h before `now`
    expect(inTrial(end, bagAt)).toBe(false);
  });
});

describe('pendingTrialWaivesMonthlyFee (a venue whose trial has NOT started yet: waived while the CHAIN trial covers the period — nothing is paid during a trial)', () => {
  it('waives when trialUntil strictly outlives the period', () => {
    expect(
      pendingTrialWaivesMonthlyFee(
        { trialDays: 0, trialUntil: new Date('2026-10-15T00:00:00Z') },
        '2026-09',
      ),
    ).toBe(true);
  });
  it('the „besplatno do 1.1.2027" example: December is waived (the trial covers every Belgrade day of it), January is billed in full', () => {
    // trial-draft.ts sends Belgrade LOCAL midnight of the picked date, which
    // serializes to 2026-12-31T23:00:00Z (CET, UTC+1) for "1.1.2027" — see
    // trialCoversPeriod's doc comment. December must be fully waived, never
    // billed, for a deal that explicitly runs through 1 Jan.
    const until = new Date('2026-12-31T23:00:00Z');
    expect(pendingTrialWaivesMonthlyFee({ trialDays: 0, trialUntil: until }, '2026-11')).toBe(true);
    expect(pendingTrialWaivesMonthlyFee({ trialDays: 0, trialUntil: until }, '2026-12')).toBe(true);
    expect(pendingTrialWaivesMonthlyFee({ trialDays: 0, trialUntil: until }, '2027-01')).toBe(
      false,
    );
  });
  it('boundary: trialUntil one second short of Belgrade midnight 1 Jan (2026-12-31T22:59:59Z) — December is billed (trial ended WITHIN December)', () => {
    expect(
      pendingTrialWaivesMonthlyFee(
        { trialDays: 0, trialUntil: new Date('2026-12-31T22:59:59Z') },
        '2026-12',
      ),
    ).toBe(false);
  });
  it('waives on a day-count trial that has not started yet (no trialUntil)', () => {
    expect(pendingTrialWaivesMonthlyFee({ trialDays: 30, trialUntil: null }, '2026-09')).toBe(true);
  });
  it('does NOT waive when the chain has no trial at all (trialDays 0, no trialUntil)', () => {
    expect(pendingTrialWaivesMonthlyFee({ trialDays: 0, trialUntil: null }, '2026-09')).toBe(false);
  });
  it('does NOT waive when trialDays is 0 and trialUntil is in the PAST (expired, inert)', () => {
    expect(
      pendingTrialWaivesMonthlyFee(
        { trialDays: 0, trialUntil: new Date('2026-01-01T00:00:00Z') },
        '2026-09',
      ),
    ).toBe(false);
  });
});

describe('monthlyFeeWaivedFor (composed: pending-trial venues use the chain trial config; started/no-trial venues keep the existing per-venue rule)', () => {
  it('pending venue (both markers null) waived while the chain trialUntil covers the period', () => {
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: null, trialStartedAt: null },
        { trialDays: 0, trialUntil: new Date('2026-10-15T00:00:00Z') },
        '2026-09',
      ),
    ).toBe(true);
  });
  it('pending venue billed once the chain trialUntil no longer covers the period', () => {
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: null, trialStartedAt: null },
        { trialDays: 0, trialUntil: new Date('2026-08-01T00:00:00Z') },
        '2026-09',
      ),
    ).toBe(false);
  });
  it('pending venue waived on a day-count chain trial (never published yet)', () => {
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: null, trialStartedAt: null },
        { trialDays: 30, trialUntil: null },
        '2026-09',
      ),
    ).toBe(true);
  });
  it('pending venue billed when the chain has no trial at all', () => {
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: null, trialStartedAt: null },
        { trialDays: 0, trialUntil: null },
        '2026-09',
      ),
    ).toBe(false);
  });
  it('started venue (trialStartedAt set) with trialEndsAt null is billed regardless of chain trial config — a no-trial venue that already published, chain config is irrelevant', () => {
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: null, trialStartedAt: new Date('2026-08-01T00:00:00Z') },
        { trialDays: 30, trialUntil: new Date('2027-01-01T00:00:00Z') },
        '2026-09',
      ),
    ).toBe(false);
  });
  it('venue with a resolved/admin-set trialEndsAt keeps the existing per-venue monthlyFeeWaived rule, chain config irrelevant', () => {
    expect(
      monthlyFeeWaivedFor(
        {
          trialEndsAt: new Date('2026-10-15T00:00:00Z'),
          trialStartedAt: new Date('2026-08-01T00:00:00Z'),
        },
        { trialDays: 0, trialUntil: null },
        '2026-09',
      ),
    ).toBe(true);
    expect(
      monthlyFeeWaivedFor(
        {
          trialEndsAt: new Date('2026-08-02T00:00:00Z'),
          trialStartedAt: new Date('2026-08-01T00:00:00Z'),
        },
        { trialDays: 0, trialUntil: null },
        '2026-09',
      ),
    ).toBe(false);
  });
  it('legacy/seeded shape — trialEndsAt set but trialStartedAt null — still uses the per-venue rule, not pending (trialEndsAt non-null already fails the "both null" pending check)', () => {
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: new Date('2026-10-15T00:00:00Z'), trialStartedAt: null },
        { trialDays: 0, trialUntil: null },
        '2026-09',
      ),
    ).toBe(true);
    expect(
      monthlyFeeWaivedFor(
        { trialEndsAt: new Date('2026-08-02T00:00:00Z'), trialStartedAt: null },
        { trialDays: 30, trialUntil: new Date('2027-01-01T00:00:00Z') },
        '2026-09',
      ),
    ).toBe(false);
  });
});

describe('trialCoversPeriod (Belgrade calendar-date comparison — direct)', () => {
  it('December rollover: end = Belgrade midnight 1 Jan (2026-12-31T23:00:00Z, CET) covers 2026-12 but not 2027-01', () => {
    const end = new Date('2026-12-31T23:00:00.000Z');
    expect(trialCoversPeriod(end, '2026-12')).toBe(true);
    expect(trialCoversPeriod(end, '2027-01')).toBe(false);
  });
  it('throws on a malformed period — a money predicate must not silently pass on NaN', () => {
    expect(() => trialCoversPeriod(new Date(), 'not-a-period')).toThrow(
      'Invalid period: "not-a-period"',
    );
    expect(() => trialCoversPeriod(new Date(), '2026-13')).toThrow('Invalid period: "2026-13"');
    expect(() => trialCoversPeriod(new Date(), '2026-00')).toThrow('Invalid period: "2026-00"');
  });
});
