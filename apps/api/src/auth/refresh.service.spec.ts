import { ConfigService } from '@nestjs/config';
import type { RefreshSubjectKind } from '@so/domain';
import type { Env } from '../config/env';
import type { DbClient } from '../db/db.module';
import { RefreshService } from './refresh.service';

const STAFF_DAYS = 7;
const BUYER_DAYS = 30;
const DAY_MS = 86_400_000;

function config(): ConfigService<Env, true> {
  return {
    get: (k: string) =>
      ({
        REFRESH_TTL_STAFF_DAYS: STAFF_DAYS,
        REFRESH_TTL_BUYER_DAYS: BUYER_DAYS,
      })[k],
  } as unknown as ConfigService<Env, true>;
}

/**
 * Captures the `values()` payload of the single insert `issue` performs. The
 * `delete().where()` stub absorbs the post-insert dead-row prune (no-op here).
 */
function dbCapturing(captured: {
  expiresAt?: Date;
  remember?: boolean;
}): DbClient {
  return {
    insert: () => ({
      values: (row: { expiresAt: Date; remember: boolean }) => {
        captured.expiresAt = row.expiresAt;
        captured.remember = row.remember;
        return Promise.resolve();
      },
    }),
    delete: () => ({ where: () => Promise.resolve() }),
  } as unknown as DbClient;
}

describe('RefreshService.ttlDays (exhaustive switch)', () => {
  it.each<[RefreshSubjectKind, number]>([
    ['USER', STAFF_DAYS],
    ['BUYER', BUYER_DAYS],
  ])('issues a %s token with the %d-day TTL', async (kind, days) => {
    const captured: { expiresAt?: Date } = {};
    const svc = new RefreshService(dbCapturing(captured), config());

    const before = Date.now();
    await svc.issue(kind, 'subject-id');
    const after = Date.now();

    const expiresAt = captured.expiresAt;
    if (!expiresAt) throw new Error('expiresAt was not captured');
    // expiresAt ≈ now + days; allow the small window the call itself spans.
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + days * DAY_MS);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(after + days * DAY_MS);
  });
});

describe('RefreshService.issue (remember-me persistence)', () => {
  it('persists remember=true on the inserted row (default is false)', async () => {
    const captured: { remember?: boolean } = {};
    const svc = new RefreshService(dbCapturing(captured), config());

    await svc.issue('USER', 'subject-id', true);

    expect(captured.remember).toBe(true);
  });

  it('defaults remember to false when omitted', async () => {
    const captured: { remember?: boolean } = {};
    const svc = new RefreshService(dbCapturing(captured), config());

    await svc.issue('USER', 'subject-id');

    expect(captured.remember).toBe(false);
  });

  // `rotate` copying `remember` forward is NOT unit-tested here: it needs a
  // select().from().where().limit() + update().set().where().returning() +
  // insert().values() DbClient stub, a real restructure of this file's single
  // insert-capturing helper, not a small addition. It IS covered end-to-end by
  // apps/api/test/auth.e2e-spec.ts ("rotation PRESERVES the remembered
  // lifetime" / "rotation of a non-remembered session stays session-scoped").
});
