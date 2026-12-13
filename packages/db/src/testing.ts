import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { sql } from 'drizzle-orm';
import type { DbExecutor } from './client';

/**
 * Guards for code that destroys data: test suites that TRUNCATE between cases
 * and dev scripts that regenerate demo rows. Two independent checks: the URL
 * is validated before connecting, and the live connection is asked which
 * database it actually landed in before anything is deleted.
 */

type Env = Record<string, string | undefined>;

export class UnsafeDatabaseError extends Error {
  override name = 'UnsafeDatabaseError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

interface DbTarget {
  host: string;
  port: string;
  database: string;
}

/** Host/port/database of a postgres URL, or null when it is not one. Never the password. */
function parseTarget(url: string): DbTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') return null;
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database) return null;
  return { host: parsed.hostname.toLowerCase(), port: parsed.port || '5432', database };
}

function targetLabel(t: DbTarget): string {
  return `${t.host}:${t.port}/${t.database}`;
}

function refuseProduction(env: Env, what: string): void {
  if (env.NODE_ENV === 'production') {
    throw new UnsafeDatabaseError(`${what} refused: NODE_ENV=production`);
  }
}

/**
 * The URL destructive test suites may connect to. Requires an explicit
 * TEST_DATABASE_URL (there is deliberately no fallback to DATABASE_URL) that
 * names a `*_test` database on a local host and is not the database
 * DATABASE_URL points at.
 */
export function resolveTestDatabaseUrl(env: Env = process.env): string {
  refuseProduction(env, 'Test database access');
  const url = env.TEST_DATABASE_URL;
  if (!url) {
    throw new UnsafeDatabaseError(
      'TEST_DATABASE_URL is not set. Destructive tests never fall back to DATABASE_URL — ' +
        'copy .env.test.example to .env.test (see docs/testing.md).',
    );
  }
  const target = parseTarget(url);
  if (!target) throw new UnsafeDatabaseError('TEST_DATABASE_URL is not a valid postgres URL');
  if (!target.database.endsWith('_test')) {
    throw new UnsafeDatabaseError(
      `TEST_DATABASE_URL database "${target.database}" must end in "_test"`,
    );
  }
  if (!LOCAL_HOSTS.has(target.host) && env.ALLOW_REMOTE_TEST_DB !== '1') {
    throw new UnsafeDatabaseError(
      `TEST_DATABASE_URL host "${target.host}" is not local; set ALLOW_REMOTE_TEST_DB=1 ` +
        'only for a disposable CI database',
    );
  }
  const app = env.DATABASE_URL ? parseTarget(env.DATABASE_URL) : null;
  if (app && targetLabel(app) === targetLabel(target)) {
    throw new UnsafeDatabaseError(
      `TEST_DATABASE_URL points at the same database as DATABASE_URL (${targetLabel(target)})`,
    );
  }
  return url;
}

/** Dev scripts that rewrite demo data run only against a local, non-production database. */
export function assertLocalDevDatabase(url: string, env: Env = process.env): void {
  refuseProduction(env, 'Dev data script');
  const target = parseTarget(url);
  if (!target) throw new UnsafeDatabaseError('DATABASE_URL is not a valid postgres URL');
  if (!LOCAL_HOSTS.has(target.host)) {
    throw new UnsafeDatabaseError(
      `Dev data scripts only run against a local database; host "${target.host}" is not local`,
    );
  }
}

/** The local docker-compose database (see docker-compose.yml). */
export const LOCAL_DEV_DATABASE_URL = 'postgres://klopino:klopino@localhost:5432/klopino';

/** DATABASE_URL (or the local compose default) — only once it is confirmed local and non-production. */
export function resolveDevDatabaseUrl(env: Env = process.env): string {
  const url = env.DATABASE_URL ?? LOCAL_DEV_DATABASE_URL;
  assertLocalDevDatabase(url, env);
  return url;
}

/** Second line of defence: ask the server which database this connection is really using. */
export async function assertSafeTestDatabase(db: DbExecutor): Promise<void> {
  const rows = await db.execute<{ name: string }>(sql`SELECT current_database() AS name`);
  const name = rows[0]?.name;
  if (!name?.endsWith('_test')) {
    throw new UnsafeDatabaseError(
      `Refusing destructive operation: current_database() is "${name ?? 'unknown'}", not *_test`,
    );
  }
}

const TABLE_NAME = /^[a-z_][a-z0-9_]*$/;

/** TRUNCATE the given tables — only after the live database is confirmed to be a test database. */
export async function truncateTestTables(db: DbExecutor, tables: readonly string[]): Promise<void> {
  if (tables.length === 0) return;
  for (const t of tables) {
    if (!TABLE_NAME.test(t)) throw new UnsafeDatabaseError(`Invalid table name "${t}"`);
  }
  await assertSafeTestDatabase(db);
  await db.execute(sql.raw(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`));
}

/**
 * Load a dotenv-style file (e.g. the repo's .env.test) into process.env
 * without overriding variables that are already set. Missing file = no-op.
 */
export function loadEnvFileIfPresent(path: string, env: Env = process.env): void {
  if (!existsSync(path)) return;
  const parsed = parseEnv(readFileSync(path, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined && value !== undefined) env[key] = value;
  }
}
