import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { logout } from './api-client';
import { useLogout } from './auth';
import { unregisterPush } from './push';

jest.mock('./api-client', () => ({
  ...jest.requireActual('./api-client'),
  logout: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('./push', () => ({ unregisterPush: jest.fn().mockResolvedValue(undefined) }));

// A shared phone: after sign-out nothing of the previous buyer may remain in
// the in-memory cache the next account would render from.
describe('useLogout', () => {
  it('unregisters push, signs out, then drops every cached query', async () => {
    const client = new QueryClient();
    client.setQueryData(['me'], { email: 'previous@example.com' });
    client.setQueryData(['reservations', 'mine'], [{ id: 'r1' }]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    const { result } = await renderHook(() => useLogout(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(unregisterPush).toHaveBeenCalled();
    expect(logout).toHaveBeenCalled();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
