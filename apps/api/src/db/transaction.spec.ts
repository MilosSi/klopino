import type { DbClient, DbTransaction } from '@so/db/client';
import { inTransaction } from './transaction';

// A fake db whose transaction() commits or rolls back like the real one: the
// callback's result resolves, its throw rejects.
function fakeDb(): DbClient {
  return {
    transaction: async <T>(fn: (tx: DbTransaction) => Promise<T>) =>
      fn({} as DbTransaction),
  } as unknown as DbClient;
}

describe('inTransaction', () => {
  it('runs deferred work after the transaction commits, in order', async () => {
    const log: string[] = [];
    await inTransaction(fakeDb(), async ({ afterCommit }) => {
      afterCommit.defer(async () => log.push('first'));
      afterCommit.defer(async () => log.push('second'));
      log.push('body');
    });
    expect(log).toEqual(['body', 'first', 'second']);
  });

  it('discards deferred work when the transaction rolls back', async () => {
    const sent = vi.fn();
    await expect(
      inTransaction(fakeDb(), async ({ afterCommit }) => {
        afterCommit.defer(async () => sent());
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(sent).not.toHaveBeenCalled();
  });
});
