import * as Sentry from '@sentry/nestjs';
import type { PinoLogger } from 'nestjs-pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { ErrorReporter } from './error-reporter.service';

vi.mock('@sentry/nestjs', () => ({
  captureException: vi.fn(),
  isInitialized: vi.fn(),
}));

function makeLogger(): { logger: PinoLogger; error: ReturnType<typeof vi.fn> } {
  const error = vi.fn();
  const logger = {
    setContext: vi.fn(),
    error,
  } as unknown as PinoLogger;
  return { logger, error };
}

describe('ErrorReporter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('forwards to Sentry when the SDK is initialized (DSN configured)', () => {
    vi.mocked(Sentry.isInitialized).mockReturnValue(true);
    const { logger, error } = makeLogger();
    const reporter = new ErrorReporter(logger);
    const boom = new Error('boom');

    reporter.captureException(boom);

    expect(Sentry.captureException).toHaveBeenCalledWith(boom);
    // Pino stays the always-on sink — Sentry is additive, never a replacement.
    expect(error).toHaveBeenCalled();
  });

  it('logs via pino only when Sentry is not initialized (no DSN)', () => {
    vi.mocked(Sentry.isInitialized).mockReturnValue(false);
    const { logger, error } = makeLogger();
    const reporter = new ErrorReporter(logger);

    reporter.captureException(new Error('boom'));

    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });

  it('never logs the bound values of a failed query', () => {
    vi.mocked(Sentry.isInitialized).mockReturnValue(false);
    const { logger, error } = makeLogger();
    const reporter = new ErrorReporter(logger);

    reporter.captureException(
      new DrizzleQueryError(
        'insert into "buyers" ("email", "password_hash") values ($1, $2)',
        ['ana@example.com', '$argon2id$v=19$secret-hash'],
        new Error(
          'duplicate key value violates unique constraint "buyers_email_unique"',
        ),
      ),
    );

    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain('insert into');
    expect(logged).not.toContain('ana@example.com');
    expect(logged).not.toContain('secret-hash');
  });
});
