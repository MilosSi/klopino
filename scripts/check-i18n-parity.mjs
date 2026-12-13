// Key-parity gate: every key in a namespace's sr.json (source of truth) must
// exist in its en.json and ru.json, and vice versa. Run in CI.
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { flattenKeys, localeFiles, readJson } from './lib/i18n-files.mjs';

const SOURCE = 'sr';
const TARGETS = ['en', 'ru'];

let problems = 0;
const report = (msg) => {
  console.error(`✗ ${msg}`);
  problems++;
};

for (const sourceFile of localeFiles(SOURCE)) {
  const dir = dirname(sourceFile);
  const sourceKeys = flattenKeys(readJson(sourceFile));

  for (const locale of TARGETS) {
    const file = join(dir, `${locale}.json`);
    if (!existsSync(file)) {
      report(`${file}: missing (sr.json exists in this namespace)`);
      continue;
    }
    const targetKeys = flattenKeys(readJson(file));
    for (const key of sourceKeys) {
      if (!targetKeys.has(key)) report(`${file}: missing key "${key}"`);
    }
    for (const key of targetKeys) {
      if (!sourceKeys.has(key)) report(`${file}: extra key "${key}" (not in ${SOURCE}.json)`);
    }
  }
}

if (problems > 0) {
  console.error(`\nKey-parity check FAILED: ${problems} problem(s).`);
  process.exit(1);
}
console.log('✓ i18n key-parity OK');
