// Cyrillic gate: Russian copy (ru.json) must be Cyrillic. Flags any string that
// has Latin letters but no Cyrillic — i.e. an untranslated/transliterated value.
import { collectStrings, localeFiles, readJson } from './lib/i18n-files.mjs';

const HAS_LATIN = /[A-Za-z]/;
const HAS_CYRILLIC = /[Ѐ-ӿ]/;

let problems = 0;
for (const file of localeFiles('ru')) {
  for (const value of collectStrings(readJson(file))) {
    if (HAS_LATIN.test(value) && !HAS_CYRILLIC.test(value)) {
      console.error(`✗ ${file}: "${value}" — Latin-only value, expected Cyrillic`);
      problems++;
    }
  }
}

if (problems > 0) {
  console.error(`\nCyrillic check FAILED: ${problems} problem(s).`);
  process.exit(1);
}
console.log('✓ Russian Cyrillic OK');
