import * as Sentry from '@sentry/react';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';

/**
 * Should a query/mutation failure reach Sentry? 4xx ApiErrors are
 * expected outcomes (401 session probe, 404, 409 state conflicts, validation)
 * — never incidents. Everything else — 5xx from the API, network failures,
 * parse/programming errors — is. Exported for the unit test.
 */
export function shouldReportError(error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return true;
}

function reportError(error: unknown): void {
  // Guard: captureException without an initialized client (no VITE_SENTRY_DSN)
  // is a silent no-op anyway, but the explicit check keeps intent visible and
  // skips building the event at all.
  if (Sentry.isInitialized() && shouldReportError(error)) {
    Sentry.captureException(error);
  }
}

/**
 * Shared React Query client. 4xx responses are never retried (a 401 session
 * probe or a 400 validation error won't fix itself); transient 5xx/network
 * errors get one retry. `staleTime` keeps the session probe from re-firing on
 * every mount/focus within half a minute. Both caches report non-4xx failures
 * to Sentry when a DSN is configured.
 */
export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: reportError }),
  mutationCache: new MutationCache({ onError: reportError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
        return failureCount < 1;
      },
    },
    mutations: { retry: false },
  },
});
