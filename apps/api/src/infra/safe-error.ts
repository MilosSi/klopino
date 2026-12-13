/**
 * Error serialization for logs, Sentry and stored diagnostics.
 *
 * A failed Drizzle query stringifies to the SQL *and every bound value* —
 * emails, phone numbers, password hashes — and its postgres cause carries the
 * offending value in `detail` and all values in `parameters`. Logging
 * `String(error)` or the raw error object therefore leaks PII. These helpers
 * keep what diagnosis needs (error type, SQL shape, postgres code, constraint,
 * table, stack frames) and drop every value.
 */

export interface SafeError {
  readonly type: string;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
  readonly table?: string;
  readonly stack?: string;
  readonly cause?: SafeError;
}

// Drizzle appends "\nparams: v1,v2,…" to the message; in a stack trace the
// frames ("\n    at …") follow it.
const BOUND_PARAMS = /\nparams:[\s\S]*?(?=\n\s+at |$)/;
const MAX_CAUSE_DEPTH = 3;

/** An error message with any bound query values removed. */
export function scrubErrorMessage(message: string): string {
  return message.replace(BOUND_PARAMS, '\nparams: [redacted]');
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function safeError(error: unknown, depth = 0): SafeError {
  if (!(error instanceof Error)) {
    return { type: typeof error, message: '[non-Error thrown]' };
  }
  // Postgres driver errors expose these as plain properties.
  const pg = error as Error & {
    code?: unknown;
    constraint_name?: unknown;
    table_name?: unknown;
  };
  const cause =
    error.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? safeError(error.cause, depth + 1)
      : undefined;
  return {
    // Some libraries (drizzle's DrizzleQueryError) never set `name`.
    type: error.name === 'Error' ? error.constructor.name : error.name,
    message: scrubErrorMessage(error.message),
    ...(stringField(pg.code) ? { code: stringField(pg.code) } : {}),
    ...(stringField(pg.constraint_name)
      ? { constraint: stringField(pg.constraint_name) }
      : {}),
    ...(stringField(pg.table_name)
      ? { table: stringField(pg.table_name) }
      : {}),
    ...(error.stack ? { stack: scrubErrorMessage(error.stack) } : {}),
    ...(cause ? { cause } : {}),
  };
}

/** One value-free line, for places that store an error (e.g. cron_runs.error). */
export function safeErrorSummary(error: unknown): string {
  const safe = safeError(error);
  const firstLine = safe.message.split('\n')[0] ?? '';
  const pg = safe.cause?.code
    ? ` [${safe.cause.code} ${safe.cause.constraint ?? ''}]`
    : '';
  return `${safe.type}: ${firstLine}${pg}`.trim();
}

interface SentryEventLike {
  message?: string;
  exception?: { values?: Array<{ value?: string }> };
}

/** Sentry `beforeSend`: scrub messages before the event leaves the process. */
export function scrubSentryEvent<E extends SentryEventLike>(event: E): E {
  if (event.message) event.message = scrubErrorMessage(event.message);
  for (const value of event.exception?.values ?? []) {
    if (value.value) value.value = scrubErrorMessage(value.value);
  }
  return event;
}
