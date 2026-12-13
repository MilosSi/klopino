import { describe, expect, it } from 'vitest';
import {
  adHocPublishable,
  adjustOffer,
  adjustTotalAllowed,
  autoPublishes,
  isoWeekday,
  plannedDailyOffers,
  publishHourReached,
  resolveEffectiveTemplate,
  templatePublishesOn,
  type TemplateLine,
  type TemplateShape,
} from './offer';
import { belgradeDateISO } from './time';

describe('adHocPublishable — "objavi danas" outside the template schedule', () => {
  const windowEnd = new Date('2026-07-05T18:30:00Z');

  it('is publishable while the pickup window has not ended', () => {
    expect(adHocPublishable(windowEnd, new Date('2026-07-05T10:00:00Z'))).toBe(true);
    expect(adHocPublishable(windowEnd, new Date('2026-07-05T18:29:59Z'))).toBe(true);
  });

  it('boundary: exactly at windowEnd there is nothing left to publish', () => {
    expect(adHocPublishable(windowEnd, windowEnd)).toBe(false);
  });

  it('is not publishable after the window ended', () => {
    expect(adHocPublishable(windowEnd, new Date('2026-07-05T20:00:00Z'))).toBe(false);
  });
});

describe('isoWeekday', () => {
  it('returns 1..7 with Monday=1, Sunday=7', () => {
    expect(isoWeekday('2026-01-01')).toBe(4); // Thursday
    expect(isoWeekday('2026-01-04')).toBe(7); // Sunday
    expect(isoWeekday('2026-01-05')).toBe(1); // Monday
  });
});

describe('templatePublishesOn', () => {
  it('is true only when the date’s ISO weekday is in daysOfWeek', () => {
    // 2026-01-03 is a Saturday (ISO 6)
    expect(templatePublishesOn([6, 7], '2026-01-03')).toBe(true);
    expect(templatePublishesOn([1, 2, 3, 4, 5], '2026-01-03')).toBe(false);
  });
});

describe('adjustOffer — committed comes from LIVE reservation rows, not counter deltas', () => {
  it('raising the total keeps committed bags and adds availability', () => {
    // 1 committed bag (e.g. one waiting buyer); set total 5 → 4 remaining
    expect(adjustOffer(1, 5)).toEqual({
      bagCountTotal: 5,
      bagCountRemaining: 4,
      status: 'PUBLISHED',
    });
  });

  it('lowering the total never makes remaining negative', () => {
    expect(adjustOffer(1, 1)).toEqual({
      bagCountTotal: 1,
      bagCountRemaining: 0,
      status: 'PUBLISHED',
    });
    expect(adjustOffer(4, 2)).toEqual({
      bagCountTotal: 2,
      bagCountRemaining: 0,
      status: 'PUBLISHED',
    });
  });

  it('“danas ništa” (0) closes the offer', () => {
    expect(adjustOffer(1, 0)).toEqual({
      bagCountTotal: 0,
      bagCountRemaining: 0,
      status: 'CLOSED',
    });
  });

  it('a total below today’s committed bags is not adjustable (0 = close is the only exception)', () => {
    expect(adjustTotalAllowed(0, 4)).toBe(true); // "danas ništa" closes the day
    expect(adjustTotalAllowed(4, 4)).toBe(true);
    expect(adjustTotalAllowed(5, 4)).toBe(true);
    expect(adjustTotalAllowed(3, 4)).toBe(false);
    expect(adjustTotalAllowed(1, 0)).toBe(true);
  });

  it('terminal outcomes stay consumed: committed includes collected/auto-closed/no-show', () => {
    // 4 bags spoken for (1 collected + 1 no-show + 2 auto-closed), nobody
    // waiting: total 4 leaves NOTHING to reserve — never "4 od 4".
    expect(adjustOffer(4, 4)).toEqual({
      bagCountTotal: 4,
      bagCountRemaining: 0,
      status: 'PUBLISHED',
    });
  });

  it('reopening a closed day still honours reservations that survived the close', () => {
    // Closed day (counters were zeroed) but 3 buyers still wait: republishing
    // 5 bags must offer only 2 new ones — the counter delta would have said 0.
    expect(adjustOffer(3, 5)).toEqual({
      bagCountTotal: 5,
      bagCountRemaining: 2,
      status: 'PUBLISHED',
    });
  });
});

describe('resolveEffectiveTemplate', () => {
  // Typed as TemplateShape (not inferred literals): the generic is bound by the
  // first argument, and a `publishMode: 'AUTO'` literal there would reject a
  // MANUAL override — the legitimate mixed-mode case these tests cover.
  const chainDefault: TemplateShape = {
    daysOfWeek: [1, 2, 3, 4, 5],
    windowStartLocal: '19:00',
    windowEndLocal: '20:00',
    publishTimeLocal: '10:00',
    publishMode: 'AUTO',
  };
  const venueOverride: TemplateShape = {
    daysOfWeek: [6, 7],
    windowStartLocal: '18:00',
    windowEndLocal: '19:00',
    publishTimeLocal: '08:00',
    publishMode: 'MANUAL',
  };

  it('uses the chain default when the venue inherits', () => {
    expect(resolveEffectiveTemplate(chainDefault, venueOverride, true)).toBe(chainDefault);
    // inherits even if no override exists
    expect(resolveEffectiveTemplate(chainDefault, null, true)).toBe(chainDefault);
  });

  it('uses the venue override when not inheriting and an override exists', () => {
    expect(resolveEffectiveTemplate(chainDefault, venueOverride, false)).toBe(venueOverride);
  });

  it('the resolved override carries its own publishTimeLocal, distinct from the chain default', () => {
    const resolved = resolveEffectiveTemplate(chainDefault, venueOverride, false);
    expect(resolved.publishTimeLocal).toBe('08:00');
    expect(resolved.publishTimeLocal).not.toBe(chainDefault.publishTimeLocal);
  });

  it('falls back to the chain default if override is missing despite the flag', () => {
    // defensive: usesChainDefault=false but no override row → chain default
    expect(resolveEffectiveTemplate(chainDefault, null, false)).toBe(chainDefault);
  });
});

// The hourly auto-publish cron gates each template on whether its configured
// publish hour has been reached yet, catching up on any hours it missed
// (e.g. cron downtime): idempotency against double-publish lives elsewhere
// (the (venue,date) unique index), not in this predicate.
describe('publishHourReached', () => {
  it('has not been reached before its hour', () => {
    expect(publishHourReached('14:00', 13)).toBe(false);
  });

  it('is reached exactly at its hour', () => {
    expect(publishHourReached('14:00', 14)).toBe(true);
  });

  it('catches up on a later hour if the cron missed its hour', () => {
    expect(publishHourReached('14:00', 18)).toBe(true);
  });

  it('is not reached before midnight-hour templates either', () => {
    expect(publishHourReached('10:00', 0)).toBe(false);
  });

  it('a 00:00 template is reached at the very first hourly run', () => {
    expect(publishHourReached('00:00', 0)).toBe(true);
  });
});

describe('autoPublishes — the hourly cron gate', () => {
  it('AUTO templates are auto-published by the cron', () => {
    expect(autoPublishes('AUTO')).toBe(true);
  });

  it('MANUAL templates are skipped by the cron (venue publishes by hand)', () => {
    expect(autoPublishes('MANUAL')).toBe(false);
  });
});

describe('belgradeDateISO', () => {
  it('returns the Belgrade-local calendar date of an instant (DST-aware)', () => {
    // 23:30Z in winter (CET +1) is already the next local day
    expect(belgradeDateISO(new Date('2026-01-15T23:30:00Z'))).toBe('2026-01-16');
    // 21:30Z in summer (CEST +2) is 23:30 local — same day
    expect(belgradeDateISO(new Date('2026-07-15T21:30:00Z'))).toBe('2026-07-15');
  });
});

describe('plannedDailyOffers (one planned offer per template line)', () => {
  const head = { windowStartLocal: '19:30', windowEndLocal: '20:30' };
  const lines: TemplateLine[] = [
    { category: 'STANDARD', bagCount: 3, price: 400 },
    { category: 'GURMAN', bagCount: 1, price: 800 },
  ];
  it('plans one PUBLISHED offer per line with snapshot price and full counts', () => {
    const planned = plannedDailyOffers(head, lines, '2026-08-10');
    expect(planned).toHaveLength(2);
    expect(planned[0]).toMatchObject({
      date: '2026-08-10',
      category: 'STANDARD',
      bagCountTotal: 3,
      bagCountRemaining: 3,
      price: 400,
      status: 'PUBLISHED',
    });
    expect(planned[1]).toMatchObject({ category: 'GURMAN', bagCountTotal: 1, price: 800 });
    // Same head ⇒ every line shares the SAME UTC window.
    expect(planned[1]?.windowStartUtc).toEqual(planned[0]?.windowStartUtc);
  });

  it('plans across a DST date without shifting the wall-clock window', () => {
    const [offer] = plannedDailyOffers(head, lines.slice(0, 1), '2026-10-25'); // EU DST fall-back
    expect(offer?.windowStartUtc.toISOString()).toBe('2026-10-25T18:30:00.000Z'); // 19:30 CET (UTC+1)
  });

  it('converts the local window to UTC in plain winter (CET +1) and summer (CEST +2)', () => {
    const [winter] = plannedDailyOffers(head, lines.slice(0, 1), '2026-01-15');
    expect(winter?.windowStartUtc.toISOString()).toBe('2026-01-15T18:30:00.000Z');
    expect(winter?.windowEndUtc.toISOString()).toBe('2026-01-15T19:30:00.000Z');
    const [summer] = plannedDailyOffers(head, lines.slice(0, 1), '2026-07-15');
    expect(summer?.windowStartUtc.toISOString()).toBe('2026-07-15T17:30:00.000Z');
    expect(summer?.windowEndUtc.toISOString()).toBe('2026-07-15T18:30:00.000Z');
  });
});
