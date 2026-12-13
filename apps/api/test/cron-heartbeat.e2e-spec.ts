import { Test } from '@nestjs/testing';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { cronRuns } from '@so/db/schema';
import { eq } from 'drizzle-orm';
import { AppModule } from './../src/app.module';
import { DB_CLIENT } from './../src/db/db.module';
import { CronHeartbeatService } from './../src/infra/cron-heartbeat.service';
import { OfferCron } from './../src/offer/offer.cron';

// every cron tick writes a cron_runs heartbeat row; a failing tick is
// recorded and SWALLOWED (never an unhandled rejection); old rows self-prune.
// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)('Cron heartbeat (e2e, DB)', () => {
  let db: DbClient;
  let heartbeat: CronHeartbeatService;
  let offerCron: OfferCron;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    db = moduleRef.get<DbClient>(DB_CLIENT);
    heartbeat = moduleRef.get(CronHeartbeatService);
    offerCron = moduleRef.get(OfferCron);
  });

  beforeEach(async () => {
    await truncateTestTables(db, [
      'chains',
      'venues',
      'users',
      'offer_templates',
      'daily_offers',
      'reservations',
      'buyers',
      'cron_runs',
    ]);
  });

  it('a cron tick writes one finished heartbeat row with its count result', async () => {
    await offerCron.publishToday();

    const rows = await db
      .select()
      .from(cronRuns)
      .where(eq(cronRuns.name, 'auto-publish'));
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (!row) throw new Error('expected a cron_runs row');
    expect(row.finishedAt).not.toBeNull();
    expect(row.error).toBeNull();
    expect(row.result).toEqual({ created: expect.any(Number) as number });
  });

  it('a failing run is contained: the promise resolves, the row records the error', async () => {
    // Must RESOLVE — a cron crash must never become an unhandled rejection.
    await expect(
      heartbeat.run('x', () => Promise.reject(new Error('boom'))),
    ).resolves.toBeNull();

    const rows = await db.select().from(cronRuns).where(eq(cronRuns.name, 'x'));
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (!row) throw new Error('expected a cron_runs row');
    expect(row.finishedAt).not.toBeNull();
    expect(row.error).toContain('boom');
    expect(row.result).toBeNull();
  });

  it('retention: a successful run prunes finished rows older than 14 days for its own name', async () => {
    const old = new Date(Date.now() - 20 * 86_400_000);
    await db.insert(cronRuns).values({
      name: 'x',
      startedAt: old,
      finishedAt: old,
      result: { ok: true },
    });
    // A DIFFERENT cron's old row must survive — pruning is per name.
    await db.insert(cronRuns).values({
      name: 'y',
      startedAt: old,
      finishedAt: old,
    });

    await heartbeat.run('x', () => Promise.resolve({ ok: 1 }));

    const xRows = await db
      .select({ startedAt: cronRuns.startedAt })
      .from(cronRuns)
      .where(eq(cronRuns.name, 'x'));
    expect(xRows).toHaveLength(1); // only the fresh run — the 20-day row is gone
    const fresh = xRows[0];
    if (!fresh) throw new Error('expected a cron_runs row');
    expect(fresh.startedAt.getTime()).toBeGreaterThan(old.getTime());

    const yRows = await db
      .select()
      .from(cronRuns)
      .where(eq(cronRuns.name, 'y'));
    expect(yRows).toHaveLength(1);
  });
});
