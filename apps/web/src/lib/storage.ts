/**
 * Read a localStorage value saved under `key`, moving one saved under the
 * project's earlier `legacyKey` across first, so a renamed key keeps the
 * user's choice. The legacy key is removed either way.
 */
export function readStoredValue(key: string, legacyKey: string): string | null {
  const legacy = localStorage.getItem(legacyKey);
  if (legacy !== null) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, legacy);
    localStorage.removeItem(legacyKey);
  }
  return localStorage.getItem(key);
}
