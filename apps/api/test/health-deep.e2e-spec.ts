import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { cronRuns } from '@so/db/schema';

import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

interface CronBody {
  name: string;
  status: string;
  healthy: boolean;
  lastSuccessAt: string | null;
}
interface DeepBody {
  status: string;
  db: boolean;
  storage: boolean;
  crons: CronBody[];
}

// /health/deep — db + storage probes and the per-cron staleness
// watchdog over cron_runs heartbeats. The phase's done-when: a KILLED cron
// (no fresh success rows on a mature system) must turn the endpoint 503.
// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)('/health/deep (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    db = moduleRef.get<DbClient>(DB_CLIENT);
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    await truncateTestTables(db, ['cron_runs']);
  });

  function cron(body: DeepBody, name: string): CronBody {
    const found = body.crons.find((c) => c.name === name);
    if (!found) throw new Error(`missing cron ${name} in response`);
    return found;
  }

  it('fresh boot (virgin cron_runs table) → 200: db+storage up, crons never-but-healthy', async () => {
    const res = await request(app.getHttpServer()).get('/health/deep');

    expect(res.status).toBe(200);
    const body = res.body as DeepBody;
    expect(body.status).toBe('ok');
    expect(body.db).toBe(true);
    expect(body.storage).toBe(true); // mock provider is always reachable
    expect(body.crons).toHaveLength(6);
    for (const c of body.crons) {
      expect(c.status).toBe('never');
      expect(c.healthy).toBe(true);
      expect(c.lastSuccessAt).toBeNull();
    }
  });

  it('killed cron: stale auto-close success on a mature system → 503 degraded, names auto-close', async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);
    const ancient = new Date(Date.now() - 30 * 86_400_000);
    // The last auto-close SUCCESS is 2h old (window = 25 min) and the system
    // itself is 30 days old (another cron's ancient success), so this is a
    // dead money-cron, not a fresh boot. No fresher auto-close rows exist.
    await db.insert(cronRuns).values([
      {
        name: 'auto-close',
        startedAt: twoHoursAgo,
        finishedAt: twoHoursAgo,
        result: { closed: 0 },
      },
      {
        name: 'auto-publish',
        startedAt: ancient,
        finishedAt: ancient,
        result: { created: 0 },
      },
    ]);

    const res = await request(app.getHttpServer()).get('/health/deep');

    expect(res.status).toBe(503);
    const body = res.body as DeepBody;
    expect(body.status).toBe('degraded');
    expect(body.db).toBe(true);
    expect(body.storage).toBe(true);
    const autoClose = cron(body, 'auto-close');
    expect(autoClose.status).toBe('stale');
    expect(autoClose.healthy).toBe(false);
    expect(autoClose.lastSuccessAt).toBe(twoHoursAgo.toISOString());
  });

  it('healthy steady state: fresh successes → 200 ok; a fresher FAILED run never counts as a success', async () => {
    const now = new Date();
    const names = [
      'auto-publish',
      'auto-close',
      'monthly-invoice',
      'push-window-reminder',
      'push-rate-reminder',
      'push-ban-lifted',
    ];
    await db.insert(cronRuns).values(
      names.map((name) => ({
        name,
        startedAt: now,
        finishedAt: now,
        result: { ok: 1 },
      })),
    );
    // An OLD success + a NEWER failure for auto-close must not mask staleness
    // logic: max(success) is what counts, and the fresh success above wins.
    await db.insert(cronRuns).values({
      name: 'auto-close',
      startedAt: new Date(now.getTime() + 1000),
      finishedAt: new Date(now.getTime() + 1000),
      error: 'boom',
    });

    const res = await request(app.getHttpServer()).get('/health/deep');

    expect(res.status).toBe(200);
    const body = res.body as DeepBody;
    expect(body.status).toBe('ok');
    for (const name of names) {
      const c = cron(body, name);
      expect(c.status).toBe('ok');
      expect(c.healthy).toBe(true);
      expect(c.lastSuccessAt).toBe(now.toISOString());
    }
  });
});
