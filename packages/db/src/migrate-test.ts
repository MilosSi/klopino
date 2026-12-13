import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDbClient } from './client';
import { assertSafeTestDatabase, loadEnvFileIfPresent, resolveTestDatabaseUrl } from './testing';

// Applies the committed migrations to the isolated test database. Same
// migrator and journal table as `drizzle-kit migrate`, but the target comes
// from TEST_DATABASE_URL and is verified before anything runs.
async function main(): Promise<void> {
  loadEnvFileIfPresent(path.resolve(__dirname, '../../../.env.test'));
  const db = createDbClient(resolveTestDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await assertSafeTestDatabase(db);
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  } finally {
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
