import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { ThemeProvider } from '../lib/theme';

/**
 * Render result plus the QueryClient it was wired with, for tests that need
 * to drive cache invalidation directly (e.g. simulating a query refetch).
 */
export type RenderWithProvidersResult = RenderResult & { queryClient: QueryClient };

/**
 * Render a component inside the real app providers (Query + Router + Theme) so
 * hooks like `useVenues`/`useNavigate`/`useTheme` work in tests. A fresh
 * QueryClient per render keeps tests isolated; retries are off for determinism.
 */
export function renderWithProviders(
  ui: ReactElement,
  { route = '/', state }: { route?: string; state?: unknown } = {},
): RenderWithProvidersResult {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // `state` mimics an in-app `navigate(route, { state })` landing (e.g. the
  // new-chain dialog handing the logo-upload failure to the chain detail).
  const entry = state === undefined ? route : { pathname: route, state };
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}
