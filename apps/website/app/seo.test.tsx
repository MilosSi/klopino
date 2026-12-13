import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import en from './i18n/locales/en.json';
import sr from './i18n/locales/sr.json';
import { pageMeta, SeoLinks } from './seo';

describe('pageMeta', () => {
  it('returns the title + description meta tuple in the requested locale', () => {
    expect(pageMeta('en', 'homepage')).toEqual(
      expect.arrayContaining([
        { title: en.homepage.meta.title },
        { name: 'description', content: en.homepage.meta.description },
      ]),
    );
  });

  it('falls back to the default locale (sr) when localeParam is undefined', () => {
    expect(pageMeta(undefined, 'partnersPage')).toEqual(
      expect.arrayContaining([
        { title: sr.partnersPage.meta.title },
        { name: 'description', content: sr.partnersPage.meta.description },
      ]),
    );
  });

  it('includes OG/Twitter tags for the requested locale + page', () => {
    const tags = pageMeta('en', 'homepage');
    expect(tags).toContainEqual({ property: 'og:title', content: en.homepage.meta.title });
    expect(tags).toContainEqual({
      property: 'og:description',
      content: en.homepage.meta.description,
    });
    expect(tags).toContainEqual({ property: 'og:type', content: 'website' });
    expect(tags).toContainEqual({ property: 'og:url', content: 'https://klopino.example/en' });
    expect(tags).toContainEqual({ property: 'og:site_name', content: 'Klopino' });
    expect(tags).toContainEqual({
      property: 'og:image',
      content: 'https://klopino.example/og-image.png',
    });
    expect(tags).toContainEqual({ property: 'og:image:width', content: '1200' });
    expect(tags).toContainEqual({ property: 'og:image:height', content: '630' });
    expect(tags).toContainEqual({ property: 'og:locale', content: 'en_GB' });
    expect(tags).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' });
    expect(tags).toContainEqual({ name: 'twitter:title', content: en.homepage.meta.title });
    expect(tags).toContainEqual({
      name: 'twitter:description',
      content: en.homepage.meta.description,
    });
    expect(tags).toContainEqual({
      name: 'twitter:image',
      content: 'https://klopino.example/og-image.png',
    });
  });

  it('resolves og:url + og:locale per page/locale (sr default, /partneri path)', () => {
    const tags = pageMeta(undefined, 'partnersPage');
    expect(tags).toContainEqual({
      property: 'og:url',
      content: 'https://klopino.example/partneri',
    });
    expect(tags).toContainEqual({ property: 'og:locale', content: 'sr_RS' });
  });

  it('resolves og:locale to ru_RU for ru', () => {
    const tags = pageMeta('ru', 'homepage');
    expect(tags).toContainEqual({ property: 'og:locale', content: 'ru_RU' });
  });
});

describe('SeoLinks', () => {
  let unmount: (() => void) | undefined;

  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  function headLinks(rel: string) {
    return Array.from(document.head.querySelectorAll(`link[rel="${rel}"]`));
  }

  it('renders canonical + hreflang alternates for a prefixed locale/page pair', () => {
    ({ unmount } = render(<SeoLinks page="/partneri" localeParam="en" />));

    const canonical = headLinks('canonical');
    expect(canonical).toHaveLength(1);
    expect(canonical[0]).toHaveAttribute('href', 'https://klopino.example/en/partneri');

    const alternates = headLinks('alternate');
    const byHrefLang = Object.fromEntries(
      alternates.map((link) => [link.getAttribute('hreflang'), link.getAttribute('href')]),
    );
    expect(byHrefLang).toEqual({
      sr: 'https://klopino.example/partneri',
      en: 'https://klopino.example/en/partneri',
      ru: 'https://klopino.example/ru/partneri',
      'x-default': 'https://klopino.example/partneri',
    });
  });

  it('defaults to sr (root path, no prefix) when localeParam is undefined', () => {
    ({ unmount } = render(<SeoLinks page="/" localeParam={undefined} />));

    const canonical = headLinks('canonical');
    expect(canonical).toHaveLength(1);
    expect(canonical[0]).toHaveAttribute('href', 'https://klopino.example/');

    const xDefault = headLinks('alternate').find(
      (link) => link.getAttribute('hreflang') === 'x-default',
    );
    expect(xDefault).toHaveAttribute('href', 'https://klopino.example/');
  });
});
