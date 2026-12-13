import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import { timestamps } from './_shared';

/**
 * One row per cron execution — the heartbeat /health/deep watches. A cron
 * that stops writing rows is a dead cron (the silent auto-close failure that
 * bills nobody). Operational data, not a business record: rows are pruned by
 * the wrapper after RETENTION_DAYS; no soft-delete semantics.
 */
export const cronRuns = pgTable(
  'cron_runs',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidv7()),
    name: text('name').notNull(), // stable @Cron names: auto-publish, auto-close, ...
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    // null = success; the message (no stack) when the run threw.
    error: text('error'),
    // the service's count object ({created}/{closed}/{sent}/...), for operators.
    result: jsonb('result'),
    ...timestamps(),
  },
  (t) => [index('cron_runs_name_started_idx').on(t.name, t.startedAt)],
);
