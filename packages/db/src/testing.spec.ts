import { createDbClient } from './client';
import {
  LOCAL_DEV_DATABASE_URL,
  UnsafeDatabaseError,
  assertLocalDevDatabase,
  assertSafeTestDatabase,
  resolveDevDatabaseUrl,
  resolveTestDatabaseUrl,
} from './testing';

const SAFE = 'postgres://klopino_test:klopino_test@localhost:5432/klopino_test';

describe('resolveTestDatabaseUrl', () => {
  it('returns an explicit, local *_test URL', () => {
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: SAFE })).toBe(SAFE);
  });

  it('accepts 127.0.0.1 and ::1 as local hosts', () => {
    const v4 = 'postgres://u:p@127.0.0.1:5432/x_test';
    const v6 = 'postgres://u:p@[::1]:5432/x_test';
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: v4 })).toBe(v4);
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: v6 })).toBe(v6);
  });

  it('refuses when TEST_DATABASE_URL is missing — never falls back to DATABASE_URL', () => {
    expect(() =>
      resolveTestDatabaseUrl({ DATABASE_URL: 'postgres://u:p@localhost:5432/klopino_test' }),
    ).toThrow(UnsafeDatabaseError);
    expect(() => resolveTestDatabaseUrl({})).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it('refuses a URL that is not a postgres connection string', () => {
    expect(() => resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'not a url' })).toThrow(
      /not a valid postgres URL/,
    );
    expect(() =>
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'mysql://u:p@localhost/x_test' }),
    ).toThrow(/not a valid postgres URL/);
  });

  it('refuses a database whose name does not end in _test', () => {
    expect(() =>
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgres://u:p@localhost:5432/klopino' }),
    ).toThrow(/must end in "_test"/);
    expect(() =>
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgres://u:p@localhost:5432/test_klopino' }),
    ).toThrow(/must end in "_test"/);
  });

  it('refuses a remote host unless ALLOW_REMOTE_TEST_DB=1', () => {
    const remote = 'postgres://u:p@db.internal:5432/klopino_test';
    expect(() => resolveTestDatabaseUrl({ TEST_DATABASE_URL: remote })).toThrow(/not local/);
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: remote, ALLOW_REMOTE_TEST_DB: '1' })).toBe(
      remote,
    );
  });

  it('refuses the same database DATABASE_URL points at, even with different credentials', () => {
    expect(() =>
      resolveTestDatabaseUrl({
        TEST_DATABASE_URL: SAFE,
        DATABASE_URL: 'postgres://other:secret@localhost:5432/klopino_test',
      }),
    ).toThrow(/same database as DATABASE_URL/);
  });

  it('allows DATABASE_URL to point at a different database', () => {
    expect(
      resolveTestDatabaseUrl({
        TEST_DATABASE_URL: SAFE,
        DATABASE_URL: 'postgres://klopino:klopino@localhost:5432/klopino',
      }),
    ).toBe(SAFE);
  });

  it('refuses outright when NODE_ENV=production', () => {
    expect(() =>
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: SAFE, NODE_ENV: 'production' }),
    ).toThrow(/NODE_ENV=production/);
  });

  it('never echoes the password in its error message', () => {
    try {
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgres://u:hunter2@db.internal/x_test' });
      expect.unreachable();
    } catch (e) {
      expect(String(e)).not.toContain('hunter2');
    }
  });
});

describe('resolveDevDatabaseUrl', () => {
  it('defaults to the local compose database', () => {
    expect(resolveDevDatabaseUrl({})).toBe(LOCAL_DEV_DATABASE_URL);
  });

  it('refuses a remote DATABASE_URL instead of seeding it', () => {
    expect(() =>
      resolveDevDatabaseUrl({ DATABASE_URL: 'postgres://u:p@prod.example.com:5432/klopino' }),
    ).toThrow(/not local/);
  });
});

describe('assertLocalDevDatabase', () => {
  it('accepts a local database outside production', () => {
    expect(() =>
      assertLocalDevDatabase('postgres://klopino:klopino@localhost:5432/klopino', {}),
    ).not.toThrow();
  });

  it('refuses a remote host and production', () => {
    expect(() => assertLocalDevDatabase('postgres://u:p@db.internal:5432/klopino', {})).toThrow(
      /not local/,
    );
    expect(() =>
      assertLocalDevDatabase('postgres://u:p@localhost:5432/klopino', { NODE_ENV: 'production' }),
    ).toThrow(/NODE_ENV=production/);
  });
});

// The runtime check needs a live server: the guard must hold even when the URL
// itself looks fine but the connection lands somewhere else (pooler alias,
// typo'd search_path, a test that reconnected). Runs in the DB-gated suite.
describe.skipIf(!process.env.RUN_DB_TESTS)('assertSafeTestDatabase (live)', () => {
  it('passes against the configured test database', async () => {
    const db = createDbClient(resolveTestDatabaseUrl(process.env), { max: 1 });
    await expect(assertSafeTestDatabase(db)).resolves.toBeUndefined();
    await db.$client.end();
  });

  it('refuses a connection whose current_database() is not *_test', async () => {
    const url = new URL(resolveTestDatabaseUrl(process.env));
    url.pathname = '/postgres';
    const db = createDbClient(url.toString(), { max: 1 });
    await expect(assertSafeTestDatabase(db)).rejects.toThrow(/current_database\(\) is "postgres"/);
    await db.$client.end();
  });
});
