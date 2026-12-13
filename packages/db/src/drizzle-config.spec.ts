import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The API image runs `drizzle-kit migrate` from node_modules/@so/db and ships
// only src/schema/ next to drizzle.config.ts, so the config may import nothing
// from this package except the schema it points at.
describe('drizzle.config.ts', () => {
  it('imports only drizzle-kit (the runtime image prunes src/ except schema/)', () => {
    const source = readFileSync(join(__dirname, '..', 'drizzle.config.ts'), 'utf8');
    const imports = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
    expect(imports).toEqual(['drizzle-kit']);
  });
});
