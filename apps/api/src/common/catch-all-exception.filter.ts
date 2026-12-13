import { type ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { ErrorReporter } from '../infra/error-reporter.service';

interface MinimalResponse {
  status(code: number): { json(body: unknown): unknown };
}

/**
 * Last-resort exception filter. Registered BEFORE DomainExceptionFilter
 * in app.module.ts providers — Nest matches global filters in REVERSE
 * registration order, so known domain errors keep their precise mapping and
 * only the rest lands here.
 *
 * Policy:
 * - HttpException < 500 (404s, validation 400s, throttler 429s…): expected
 *   outcomes — delegate to Nest's default handling untouched, never reported.
 * - HttpException >= 500: report to Sentry, then let Nest defaults answer so
 *   the intended status (e.g. 503) survives.
 * - Everything else (a programming error escaping a service): report, respond
 *   with the same stable body shape as DomainExceptionFilter — no message, no
 *   stack, just a translatable code + the requestId for log correlation.
 */
@Catch()
export class CatchAllExceptionFilter extends BaseExceptionFilter {
  constructor(private readonly reporter: ErrorReporter) {
    // No adapter arg: as an APP_FILTER provider Nest property-injects
    // HttpAdapterHost, which BaseExceptionFilter falls back to.
    super();
  }

  override catch(error: unknown, host: ArgumentsHost): void {
    if (error instanceof HttpException) {
      if (error.getStatus() >= 500) this.reporter.captureException(error);
      super.catch(error, host);
      return;
    }
    this.reporter.captureException(error);
    const http = host.switchToHttp();
    const res = http.getResponse<MinimalResponse>();
    const req = http.getRequest<{ id?: string }>();
    res.status(500).json({
      statusCode: 500,
      code: 'INTERNAL',
      requestId: req.id,
    });
  }
}
