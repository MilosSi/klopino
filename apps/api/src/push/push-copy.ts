import type { PushKind, PushLocale } from '@so/contracts';
import en from './copy/en.json';
import ru from './copy/ru.json';
import sr from './copy/sr.json';

/**
 * Server-side notification copy. The JSON files sit under the SAME CI gates as
 * the app locales (key parity, sr diacritics, ru Cyrillic — the check scripts
 * walk every {sr,en,ru}.json in the repo). `satisfies` makes a missing kind a
 * compile error.
 */
type CopyEntry = { title: string; body: string };
type Catalog = Record<PushKind, CopyEntry>;

const CATALOG: Record<PushLocale, Catalog> = {
  sr: sr satisfies Catalog,
  en: en satisfies Catalog,
  ru: ru satisfies Catalog,
};

/** "{{name}}" interpolation; unknown placeholders stay literal (a send must never throw). */
function interpolate(template: string, params: Record<string, string>): string {
  return template.replace(
    /\{\{(\w+)\}\}/g,
    (whole, name: string) => params[name] ?? whole,
  );
}

export function composePush(
  kind: PushKind,
  locale: PushLocale,
  params: Record<string, string>,
): CopyEntry {
  const entry = CATALOG[locale][kind];
  return {
    title: interpolate(entry.title, params),
    body: interpolate(entry.body, params),
  };
}
