import { describe, expect, it } from 'vitest';
import { assertLocaleParam, htmlLang, localePath, prerenderPaths } from './site';

describe('localePath', () => {
  it('sr lives at the root path without a prefix', () => {
    expect(localePath('sr', '/')).toBe('/');
    expect(localePath('sr', '/partneri')).toBe('/partneri');
  });
  it('en/ru get a path prefix', () => {
    expect(localePath('en', '/')).toBe('/en');
    expect(localePath('ru', '/partneri')).toBe('/ru/partneri');
  });
});

describe('prerenderPaths', () => {
  it('cartesian product of pages x locales — 6 paths', () => {
    expect(prerenderPaths().sort()).toEqual(
      ['/', '/partneri', '/en', '/en/partneri', '/ru', '/ru/partneri'].sort(),
    );
  });
});

describe('htmlLang', () => {
  it('sr copy is Latin script, so the <html lang> must be sr-Latn (not bare sr)', () => {
    expect(htmlLang('sr')).toBe('sr-Latn');
  });
  it('en/ru pass through unchanged', () => {
    expect(htmlLang('en')).toBe('en');
    expect(htmlLang('ru')).toBe('ru');
  });
});

describe('assertLocaleParam', () => {
  it('allows undefined (sr at root) and en/ru', () => {
    expect(() => assertLocaleParam(undefined)).not.toThrow();
    expect(() => assertLocaleParam('en')).not.toThrow();
    expect(() => assertLocaleParam('ru')).not.toThrow();
  });
  it('throws 404 for unknown values and the explicit sr prefix', () => {
    for (const bad of ['xx', 'sr']) {
      let status = 0;
      try {
        assertLocaleParam(bad);
      } catch (thrown) {
        if (thrown instanceof Response) status = thrown.status;
      }
      expect(status).toBe(404);
    }
  });
});
