import type { DbClient, DbTransaction } from '@so/db/client';

/**
 * Side effects that must only happen once the transaction they describe has
 * committed — today, buyer notifications. Deferred work is discarded if the
 * transaction rolls back.
 *
 * Delivery guarantee: at most once, after commit. There is no outbox: if the
 * process dies between commit and the callback, that notification is lost.
 * Each deferred task must handle its own errors (the push sender never
 * throws) — the business transaction is already committed when it runs.
 */
export class AfterCommit {
  private readonly tasks: Array<() => Promise<unknown>> = [];

  defer(task: () => Promise<unknown>): void {
    this.tasks.push(task);
  }

  /** Run the deferred tasks in order. Called only by `inTransaction`. */
  async run(): Promise<void> {
    for (const task of this.tasks.splice(0)) {
      await task();
    }
  }
}

/** A transaction handle plus the hook for work that must wait for its commit. */
export interface TxScope {
  readonly tx: DbTransaction;
  readonly afterCommit: AfterCommit;
}

/** `db.transaction`, plus deferred side effects that run only after commit. */
export async function inTransaction<T>(
  db: DbClient,
  work: (scope: TxScope) => Promise<T>,
): Promise<T> {
  const afterCommit = new AfterCommit();
  const result = await db.transaction((tx) => work({ tx, afterCommit }));
  await afterCommit.run();
  return result;
}
