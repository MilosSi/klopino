import { Inject, Injectable } from '@nestjs/common';
import { cronRuns } from '@so/db/schema';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { ErrorReporter } from './error-reporter.service';
import { safeError, safeErrorSummary } from './safe-error';

const RETENTION_DAYS = 14;

/**
 * Wraps every cron body — writes the heartbeat row /health/deep watches,
 * reports failures (pino error + Sentry via ErrorReporter) and SWALLOWS them:
 * a cron tick may fail, but it must fail loudly-and-contained, never as an
 * unhandled rejection. Also prunes rows older than RETENTION_DAYS (piggybacked,
 * no extra cron).
 */
@Injectable()
export class CronHeartbeatService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reporter: ErrorReporter,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CronHeartbeatService.name);
  }

  /**
   * Returns the work's result on success so direct callers (tests, push crons
   * that surface their `{sent}` counts) keep their contract; null on failure —
   * the error lives in the row and the reporter, never in the caller.
   */
  async run<T>(name: string, work: () => Promise<T>): Promise<T | null> {
    const startedAt = new Date();
    const inserted = await this.db
      .insert(cronRuns)
      .values({ name, startedAt })
      .returning({ id: cronRuns.id });
    const row = inserted[0];
    if (!row) return null; // insert cannot conflict; guard for noUncheckedIndexedAccess
    let outcome: T | null = null;
    try {
      outcome = await work();
      await this.db
        .update(cronRuns)
        .set({ finishedAt: new Date(), result: outcome ?? null })
        .where(eq(cronRuns.id, row.id));
    } catch (error) {
      this.logger.error(
        { cron: name, error: safeError(error) },
        'cron run failed',
      );
      this.reporter.captureException(error);
      await this.db
        .update(cronRuns)
        .set({ finishedAt: new Date(), error: safeErrorSummary(error) })
        .where(eq(cronRuns.id, row.id));
    }
    // Retention: delete old rows for THIS name (cheap, indexed, idempotent).
    await this.db
      .delete(cronRuns)
      .where(
        and(
          eq(cronRuns.name, name),
          isNotNull(cronRuns.finishedAt),
          lt(
            cronRuns.startedAt,
            new Date(startedAt.getTime() - RETENTION_DAYS * 86_400_000),
          ),
        ),
      );
    return outcome;
  }
}
