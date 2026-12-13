import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

/**
 * Backend-only database client. Created from a connection string (never reads
 * env here) so the API owns configuration. Frontends must NOT import this.
 */
export function createDbClient(connectionString: string, options?: Parameters<typeof postgres>[1]) {
  const sql = postgres(connectionString, options);
  return drizzle(sql, { schema });
}

export type DbClient = ReturnType<typeof createDbClient>;

/** The transaction handle passed to `db.transaction(async (tx) => ...)`. */
export type DbTransaction = Parameters<Parameters<DbClient['transaction']>[0]>[0];

/** Anything that can run queries — the client or a transaction. */
export type DbExecutor = DbClient | DbTransaction;
