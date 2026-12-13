import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { createDbClient, type DbClient } from './client';
import { resolveTestDatabaseUrl, truncateTestTables } from './testing';

// Migration 0041 must stop — not merge, not delete — when two live accounts
// hold the same address in different casing. Replays its guard block against
// a database where the CHECK is temporarily lifted, inside a transaction that
// is always rolled back.
const MIGRATION = readFileSync(
  path.resolve(__dirname, '../migrations/0041_canonical_account_emails.sql'),
  'utf8',
);
const guardBlock = MIGRATION.split('--> statement-breakpoint')[0] ?? '';

class Rollback extends Error {}

describe.skipIf(!process.env.RUN_DB_TESTS)('migration 0041 conflict guard', () => {
  let db: DbClient;

  beforeAll(async () => {
    db = createDbClient(resolveTestDatabaseUrl(), { onnotice: () => undefined });
    await truncateTestTables(db, ['chains', 'buyers', 'users']);
  });
  afterAll(async () => {
    await db.$client.end();
  });

  async function guardOutcome(seed: string[]): Promise<string> {
    let outcome = 'passed';
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`ALTER TABLE buyers DROP CONSTRAINT buyers_email_canonical`);
        for (const [i, email] of seed.entries()) {
          await tx.execute(
            sql`INSERT INTO buyers (id, name, email, password_hash, phone)
                VALUES (gen_random_uuid(), 'B', ${email}, 'h', ${`+38160000000${i}`})`,
          );
        }
        try {
          await tx.execute(sql.raw(`SAVEPOINT guard; ${guardBlock}`));
        } catch (error) {
          outcome =
            error instanceof Error
              ? ((error.cause as Error | undefined)?.message ?? error.message)
              : 'error';
        }
        throw new Rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      });
    return outcome;
  }

  it('passes when every live address is unique case-insensitively', async () => {
    expect(await guardOutcome(['Ana@Example.com', 'bojan@example.com'])).toBe('passed');
  });

  it('stops with a count (never the addresses) when two live accounts collide', async () => {
    const outcome = await guardOutcome(['ana@example.com', ' Ana@Example.com']);
    expect(outcome).toMatch(/1 buyer and 0 staff address\(es\)/);
    expect(outcome).not.toContain('example.com');
  });
});
