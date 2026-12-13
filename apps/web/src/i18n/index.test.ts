import { afterEach, describe, expect, it } from 'vitest';
import i18n from './index';

describe('document language', () => {
  afterEach(async () => {
    await i18n.changeLanguage('sr');
  });

  it('keeps <html lang> in step with the active language (Serbian is Latin script)', async () => {
    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');
    await i18n.changeLanguage('ru');
    expect(document.documentElement.lang).toBe('ru');
    await i18n.changeLanguage('sr');
    expect(document.documentElement.lang).toBe('sr-Latn');
  });
});
