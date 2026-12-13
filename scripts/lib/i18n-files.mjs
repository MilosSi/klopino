import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', '.git', '.turbo', 'coverage']);

/** Recursively list files under dir, skipping build/vendor folders. */
export function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

/** All `<locale>.json` files in the repo (e.g. every `sr.json`). */
export function localeFiles(locale, root = process.cwd()) {
  return walk(root).filter((f) => basename(f) === `${locale}.json`);
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Flatten nested object keys into dot paths. */
export function flattenKeys(obj, prefix = '', keys = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenKeys(v, key, keys);
    } else {
      keys.add(key);
    }
  }
  return keys;
}

/** Collect all string leaf values from a nested object. */
export function collectStrings(obj, out = []) {
  for (const v of Object.values(obj)) {
    if (typeof v === 'string') out.push(v);
    else if (v && typeof v === 'object') collectStrings(v, out);
  }
  return out;
}
