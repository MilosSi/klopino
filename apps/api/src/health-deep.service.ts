import { Inject, Injectable } from '@nestjs/common';
import type { DeepHealthResponse } from '@so/contracts';
import { cronRuns } from '@so/db/schema';
import { evaluateCronHealth } from '@so/domain';
import { and, isNotNull, isNull, max, min, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from './db/db.module';
import { StorageService } from './infra/storage/storage.service';
import { safeError } from './infra/safe-error';

/** What the heartbeat table says — null when the DB itself is unreachable. */
interface HeartbeatSnapshot {
  lastSuccessByName: Map<string, Date>;
  systemSince: Date | null;
}

/**
 * Deep readiness — DB probe, storage probe, and the per-cron staleness
 * watchdog over `cron_runs` heartbeats. The evaluation itself is pure
 * `@so/domain` (`evaluateCronHealth`); this service only gathers the facts.
 */
@Injectable()
export class HealthDeepService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(HealthDeepService.name);
  }

  async check(now = new Date()): Promise<DeepHealthResponse> {
    const dbUp = await this.probeDb();
    const storageUp = await this.storage.isHealthy();
    // With the DB down the heartbeats are unreadable: report every cron as
    // 'never'/healthy and let the db flag alone drive the 503 — one outage,
    // one cause, not seven.
    const heartbeats = dbUp ? await this.readHeartbeats() : null;
    const { healthy: cronsHealthy, crons } = evaluateCronHealth(
      heartbeats?.lastSuccessByName ?? new Map<string, Date>(),
      now,
      heartbeats?.systemSince ?? null,
    );
    const healthy = dbUp && storageUp && cronsHealthy;
    if (!healthy) {
      this.logger.warn(
        {
          db: dbUp,
          storage: storageUp,
          unhealthyCrons: crons.filter((c) => !c.healthy).map((c) => c.name),
        },
        'deep health degraded',
      );
    }
    return {
      status: healthy ? 'ok' : 'degraded',
      db: dbUp,
      storage: storageUp,
      crons: [...crons],
    };
  }

  private async probeDb(): Promise<boolean> {
    try {
      await this.db.execute(sql`SELECT 1`);
      return true;
    } catch (error) {
      this.logger.error(
        { op: 'dbProbe', error: safeError(error) },
        'db health probe failed',
      );
      return false;
    }
  }

  /** One grouped query: latest SUCCESS per cron + the oldest row of any cron. */
  private async readHeartbeats(): Promise<HeartbeatSnapshot> {
    const successes = await this.db
      .select({ name: cronRuns.name, lastSuccessAt: max(cronRuns.startedAt) })
      .from(cronRuns)
      .where(and(isNotNull(cronRuns.finishedAt), isNull(cronRuns.error)))
      .groupBy(cronRuns.name);
    const [oldest] = await this.db
      .select({ since: min(cronRuns.startedAt) })
      .from(cronRuns);
    const lastSuccessByName = new Map<string, Date>();
    for (const row of successes) {
      if (row.lastSuccessAt !== null) {
        lastSuccessByName.set(row.name, row.lastSuccessAt);
      }
    }
    return { lastSuccessByName, systemSince: oldest?.since ?? null };
  }
}
