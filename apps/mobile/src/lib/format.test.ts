import {
  CURRENCY_UNIT,
  formatAmount,
  formatPrice,
  formatDate,
  formatDistance,
  formatStars,
  publishHourLabel,
  formatMonthYear,
  formatTime,
  formatWindow,
  haversineMeters,
  isSameBelgradeDay,
  isSameBelgradeMonth,
  pluralCategory,
} from './format';

describe('formatTime (Belgrade wall-clock)', () => {
  it('renders a UTC instant as Belgrade time', () => {
    expect(formatTime(new Date('2026-07-14T15:30:00Z'), 'sr')).toBe('17:30');
  });
});

describe('formatDate (history rows)', () => {
  it('renders day + month per locale in Belgrade time', () => {
    // 23:30Z on the 13th is already the 14th in Belgrade (CEST).
    expect(formatDate(new Date('2026-07-13T23:30:00Z'), 'sr')).toBe('14. jul');
    expect(formatDate(new Date('2026-07-13T23:30:00Z'), 'en')).toBe('14 July');
  });
});

describe('formatMonthYear (history month sections)', () => {
  it('renders standalone month + year per locale, no trailing punctuation', () => {
    expect(formatMonthYear(new Date('2026-06-15T12:00:00Z'), 'sr')).toBe('jun 2026');
    expect(formatMonthYear(new Date('2026-06-15T12:00:00Z'), 'en')).toBe('June 2026');
    expect(formatMonthYear(new Date('2026-06-15T12:00:00Z'), 'ru')).toBe('июнь 2026');
  });
});

describe('isSameBelgradeMonth ("Ovaj mesec" section label)', () => {
  it('true within the same Belgrade month', () => {
    expect(
      isSameBelgradeMonth(new Date('2026-07-01T06:00:00Z'), new Date('2026-07-31T12:00:00Z')),
    ).toBe(true);
  });
  it('false across Belgrade month boundary even when UTC months match', () => {
    // 22:30Z on June 30 = July 1 in Belgrade (CEST).
    expect(
      isSameBelgradeMonth(new Date('2026-06-30T22:30:00Z'), new Date('2026-06-15T12:00:00Z')),
    ).toBe(false);
  });
});

describe('isSameBelgradeDay ("danas" in the cancel-deadline copy)', () => {
  it('true within the same Belgrade calendar day', () => {
    expect(
      isSameBelgradeDay(new Date('2026-07-14T06:00:00Z'), new Date('2026-07-14T20:00:00Z')),
    ).toBe(true);
  });
  it('false across Belgrade midnight even when UTC days match', () => {
    // 22:30Z = 00:30 next day in Belgrade (CEST).
    expect(
      isSameBelgradeDay(new Date('2026-07-14T12:00:00Z'), new Date('2026-07-14T22:30:00Z')),
    ).toBe(false);
  });
});

describe('formatWindow (Europe/Belgrade wall-clock, 24h)', () => {
  it('renders a UTC window in Belgrade time', () => {
    // 17:30Z in July = 19:30 in Belgrade (CEST).
    const start = new Date('2026-07-14T17:30:00.000Z');
    const end = new Date('2026-07-14T18:30:00.000Z');
    expect(formatWindow(start, end, 'sr')).toBe('19:30–20:30');
  });

  it('handles the winter offset (CET)', () => {
    const start = new Date('2026-01-14T18:30:00.000Z');
    const end = new Date('2026-01-14T19:30:00.000Z');
    expect(formatWindow(start, end, 'sr')).toBe('19:30–20:30');
  });
});

describe('formatStars (venue average, always one decimal)', () => {
  it('localizes the decimal separator', () => {
    expect(formatStars(4.6, 'sr')).toBe('4,6');
    expect(formatStars(4.6, 'en')).toBe('4.6');
    expect(formatStars(4.6, 'ru')).toBe('4,6');
  });
  it('a whole number keeps its decimal (5,0 — not a suspicious bare 5)', () => {
    expect(formatStars(5, 'sr')).toBe('5,0');
  });
});

describe('publishHourLabel ("Ponude obično oko 17h")', () => {
  it('whole hours read as "17h", halves keep the minutes', () => {
    expect(publishHourLabel('17:00')).toBe('17h');
    expect(publishHourLabel('09:00')).toBe('9h');
    expect(publishHourLabel('17:30')).toBe('17:30');
  });
  it('junk input returns null (the row simply says nothing)', () => {
    expect(publishHourLabel('')).toBeNull();
    expect(publishHourLabel('abc')).toBeNull();
  });
});

describe('formatDistance', () => {
  it('meters under 1 km, rounded to tens', () => {
    expect(formatDistance(404, 'sr')).toBe('400 m');
    expect(formatDistance(846, 'sr')).toBe('850 m');
  });

  it('kilometers with a locale decimal (sr comma)', () => {
    expect(formatDistance(1200, 'sr')).toBe('1,2 km');
    expect(formatDistance(1200, 'en')).toBe('1.2 km');
  });

  it('whole kilometers without a trailing decimal', () => {
    expect(formatDistance(2000, 'sr')).toBe('2 km');
  });
});

describe('pluralCategory (bags-left copy)', () => {
  it('sr: 1 kesa / 3 kese / 5 kesa', () => {
    expect(pluralCategory('sr', 1)).toBe('one');
    expect(pluralCategory('sr', 3)).toBe('few');
    expect(pluralCategory('sr', 5)).toBe('other');
    expect(pluralCategory('sr', 21)).toBe('one');
  });

  it('en: 1 → one, everything else → other', () => {
    expect(pluralCategory('en', 1)).toBe('one');
    expect(pluralCategory('en', 2)).toBe('other');
  });

  it('ru: maps "many" into other so three keys cover all locales', () => {
    expect(pluralCategory('ru', 1)).toBe('one');
    expect(pluralCategory('ru', 3)).toBe('few');
    expect(pluralCategory('ru', 5)).toBe('other');
  });
});

describe('haversineMeters', () => {
  it('zero for the same point and ~plausible for a known pair', () => {
    expect(haversineMeters({ lat: 44.8, lng: 20.46 }, { lat: 44.8, lng: 20.46 })).toBe(0);
    // Kalemegdan → Slavija is roughly 3 km.
    const d = haversineMeters({ lat: 44.8231, lng: 20.4504 }, { lat: 44.8026, lng: 20.4661 });
    expect(d).toBeGreaterThan(2200);
    expect(d).toBeLessThan(3200);
  });
});

describe('formatPrice / formatAmount (integer RSD, locale grouping)', () => {
  it('appends the one currency unit to a grouped integer', () => {
    expect(formatPrice(400, 'sr')).toBe('400 RSD');
    expect(formatPrice(1500, 'en')).toBe('1,500 RSD');
    expect(formatPrice(1500, 'sr')).toBe('1.500 RSD');
  });

  it('formats the bare amount for layouts that set the unit separately', () => {
    expect(formatAmount(1500, 'sr')).toBe('1.500');
    expect(CURRENCY_UNIT).toBe('RSD');
  });
});
