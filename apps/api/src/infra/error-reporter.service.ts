import { Injectable } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { PinoLogger } from 'nestjs-pino';
import { safeError } from './safe-error';

/**
 * The one sink every unexpected exception flows through. Pino is the
 * always-on record; Sentry is additive and only fires when the SDK was
 * initialized at bootstrap (SENTRY_DSN set — see main.ts). Call sites and DI
 * never change based on whether Sentry is configured.
 */
@Injectable()
export class ErrorReporter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(ErrorReporter.name);
  }

  captureException(error: unknown): void {
    this.logger.error({ error: safeError(error) }, 'exception reported');
    if (Sentry.isInitialized()) {
      Sentry.captureException(error);
    }
  }
}
