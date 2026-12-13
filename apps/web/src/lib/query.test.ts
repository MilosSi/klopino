import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { queryClient, shouldReportError } from './query';

describe('shouldReportError (Sentry gate)', () => {
  it('skips 4xx ApiErrors — expected outcomes (401 probe, 404, 409 conflicts), not incidents', () => {
    expect(shouldReportError(new ApiError('AUTH_UNAUTHENTICATED', 401))).toBe(false);
    expect(shouldReportError(new ApiError('UNKNOWN', 404))).toBe(false);
    expect(shouldReportError(new ApiError('RESERVATION_SOLD_OUT', 409))).toBe(false);
    expect(shouldReportError(new ApiError('BAG_PRICE_OUT_OF_RANGE', 422))).toBe(false);
  });

  it('reports 5xx ApiErrors — the server broke', () => {
    expect(shouldReportError(new ApiError('INTERNAL', 500))).toBe(true);
    expect(shouldReportError(new ApiError('UNKNOWN', 503))).toBe(true);
  });

  it('reports non-ApiError failures (network down, JSON parse, programming errors)', () => {
    expect(shouldReportError(new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldReportError(new Error('boom'))).toBe(true);
  });

  it('wires the gate into both caches of the shared client', () => {
    expect(queryClient.getQueryCache().config.onError).toBeDefined();
    expect(queryClient.getMutationCache().config.onError).toBeDefined();
  });
});
