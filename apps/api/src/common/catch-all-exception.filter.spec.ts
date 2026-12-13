import {
  type ArgumentsHost,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErrorReporter } from '../infra/error-reporter.service';
import { CatchAllExceptionFilter } from './catch-all-exception.filter';

function makeReporter(): ErrorReporter {
  return { captureException: vi.fn() } as unknown as ErrorReporter;
}

function makeHost(requestId?: string): {
  host: ArgumentsHost;
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
} {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ id: requestId }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('CatchAllExceptionFilter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('turns an unknown Error into the stable 500 shape and reports it', () => {
    const reporter = makeReporter();
    const filter = new CatchAllExceptionFilter(reporter);
    const { host, status, json } = makeHost('req-123');
    const boom = new Error('boom');

    filter.catch(boom, host);

    expect(reporter.captureException).toHaveBeenCalledWith(boom);
    expect(status).toHaveBeenCalledWith(500);
    // Same body shape as DomainExceptionFilter: no message, no stack — a
    // stable code the frontends translate + the requestId for tracing.
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      code: 'INTERNAL',
      requestId: 'req-123',
    });
  });

  it('reports non-Error throwables too (a thrown string is still an incident)', () => {
    const reporter = makeReporter();
    const filter = new CatchAllExceptionFilter(reporter);
    const { host, json } = makeHost(undefined);

    filter.catch('nope', host);

    expect(reporter.captureException).toHaveBeenCalledWith('nope');
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      code: 'INTERNAL',
      requestId: undefined,
    });
  });

  it('delegates a 4xx HttpException to Nest defaults WITHOUT reporting (a 404 is not an incident)', () => {
    const superCatch = vi
      .spyOn(BaseExceptionFilter.prototype, 'catch')
      .mockImplementation(() => undefined);
    const reporter = makeReporter();
    const filter = new CatchAllExceptionFilter(reporter);
    const { host, status } = makeHost('req-404');
    const notFound = new NotFoundException();

    filter.catch(notFound, host);

    expect(reporter.captureException).not.toHaveBeenCalled();
    // Nest's default handling keeps the framework's status + body untouched.
    expect(superCatch).toHaveBeenCalledWith(notFound, host);
    expect(status).not.toHaveBeenCalled();
  });

  it('reports a 5xx HttpException but still lets Nest defaults answer (status preserved)', () => {
    const superCatch = vi
      .spyOn(BaseExceptionFilter.prototype, 'catch')
      .mockImplementation(() => undefined);
    const reporter = makeReporter();
    const filter = new CatchAllExceptionFilter(reporter);
    const { host } = makeHost('req-503');
    const unavailable = new ServiceUnavailableException();

    filter.catch(unavailable, host);

    expect(reporter.captureException).toHaveBeenCalledWith(unavailable);
    expect(superCatch).toHaveBeenCalledWith(unavailable, host);
  });

  it('treats an HttpException subclass by its runtime status, not its class name', () => {
    vi.spyOn(BaseExceptionFilter.prototype, 'catch').mockImplementation(
      () => undefined,
    );
    const reporter = makeReporter();
    const filter = new CatchAllExceptionFilter(reporter);
    const { host } = makeHost();
    const teapot = new HttpException('short and stout', 418);

    filter.catch(teapot, host);

    expect(reporter.captureException).not.toHaveBeenCalled();
  });
});
