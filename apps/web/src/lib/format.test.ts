import { describe, expect, it } from 'vitest';
import {
  CURRENCY_UNIT,
  EM_DASH,
  formatDayHeading,
  formatNumber,
  formatPercent,
  formatPercentFixed,
  formatPrice,
  formatTime,
  formatWindow,
  localeTag,
  toDateInputValue,
} from './format';

describe('localeTag', () => {
  it('maps app locales to full BCP-47 tags (CLAUDE.md §2; sr copy is Latin script)', () => {
    expect(localeTag('sr')).toBe('sr-Latn-RS');
    expect(localeTag('en')).toBe('en-GB');
    expect(localeTag('ru')).toBe('ru-RU');
  });
  it('falls back to Serbian for anything unexpected', () => {
    expect(localeTag('de')).toBe('sr-Latn-RS');
  });
});

describe('formatPrice', () => {
  it('renders integer RSD with no decimals in every locale', () => {
    expect(formatPrice(400, 'sr')).toBe('400 RSD');
    expect(formatPrice(400, 'en')).toBe('400 RSD');
    expect(formatPrice(400, 'ru')).toBe('400 RSD');
  });
  it('groups thousands per locale', () => {
    expect(formatPrice(1500, 'en')).toBe('1,500 RSD');
    expect(CURRENCY_UNIT).toBe('RSD');
  });
});

describe('formatTime', () => {
  it('renders HH:mm', () => {
    const date = new Date(2026, 6, 3, 19, 30);
    expect(formatTime(date, 'sr')).toBe('19:30');
  });
});

describe('formatWindow', () => {
  it('renders a pickup window as "HH:mm – HH:mm"', () => {
    const start = new Date(2026, 6, 24, 19, 30);
    const end = new Date(2026, 6, 24, 20, 30);
    expect(formatWindow(start, end, 'sr')).toBe('19:30 – 20:30');
  });
});

describe('formatDayHeading', () => {
  it('renders a weekday + date heading in the active locale', () => {
    const date = new Date(2026, 6, 3);
    expect(formatDayHeading(date, 'en').toLowerCase()).toContain('friday');
    expect(formatDayHeading(date, 'sr')).toContain('petak');
  });
});

describe('formatPercent', () => {
  it('trims the decimal when the value is a whole percent', () => {
    expect(formatPercent(0.7, 'sr')).toBe('70%');
    expect(formatPercent(0.7, 'en')).toBe('70%');
  });
  it('keeps one decimal when the value is not a whole percent', () => {
    expect(formatPercent(0.268, 'sr')).toBe('26,8%');
  });
  it('null renders as the shared em-dash', () => {
    expect(formatPercent(null, 'sr')).toBe(EM_DASH);
  });
});

describe('formatPercentFixed', () => {
  it('always renders one decimal — even on a whole percent, unlike formatPercent', () => {
    expect(formatPercentFixed(0.7, 'sr')).toBe('70,0%');
    expect(formatPercentFixed(0.7, 'en')).toBe('70.0%');
  });
  it('matches formatPercent when the value already has one decimal', () => {
    expect(formatPercentFixed(0.268, 'sr')).toBe('26,8%');
  });
  it('null renders as the shared em-dash', () => {
    expect(formatPercentFixed(null, 'sr')).toBe(EM_DASH);
  });
});

describe('toDateInputValue', () => {
  it('a LOCAL-midnight date round-trips to its own calendar day in every timezone', () => {
    // The trial dialogs SAVE local midnight — an ISO-based (UTC) prefill
    // Would read one day earlier anywhere east of Greenwich.
    expect(toDateInputValue(new Date('2027-06-01T00:00:00'))).toBe('2027-06-01');
    expect(toDateInputValue(new Date(2027, 5, 1))).toBe('2027-06-01');
  });

  it('zero-pads single-digit months and days', () => {
    expect(toDateInputValue(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
});

describe('formatNumber', () => {
  it('groups thousands per locale', () => {
    expect(formatNumber(1500, 'sr')).toBe('1.500');
    expect(formatNumber(1500, 'en')).toBe('1,500');
  });
  it('renders small integers with no separators', () => {
    expect(formatNumber(70, 'sr')).toBe('70');
  });
});
