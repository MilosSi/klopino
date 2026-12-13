import { describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { useLogout } from './auth';
import { queryClient } from './query';

const navigate = vi.fn();
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

function wrapper({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

// Even when the API cannot be reached, signing out must not leave the
// previous user's data in the cache or on screen.
describe('useLogout', () => {
  it.each([
    ['the API revokes the session', async () => new Response(null, { status: 204 })],
    ['the API is unreachable', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('clears cached data and returns to login when %s', async (_case, impl) => {
    vi.stubGlobal('fetch', vi.fn(impl));
    queryClient.setQueryData(['users', 'me'], { email: 'previous@example.com' });

    const { result } = renderHook(() => useLogout(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(navigate).toHaveBeenCalledWith('/login', { replace: true });
    vi.unstubAllGlobals();
  });
});
