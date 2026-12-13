import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, API_BASE_URL, ApiError } from './api-client';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

describe('apiFetch 401 → refresh → retry (single-flight)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('retries the original request once after a successful refresh', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' })) // GET /venues
      .mockResolvedValueOnce(json(200, { accessToken: '', refreshToken: '' })) // POST /auth/refresh
      .mockResolvedValueOnce(json(200, [{ id: 'v1' }])); // retried GET
    const result = await apiFetch<{ id: string }[]>('/venues');
    expect(result).toEqual([{ id: 'v1' }]);
    expect(fetchMock.mock.calls[1]?.[0]).toContain('/auth/refresh');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('N concurrent 401s share ONE refresh call', async () => {
    let refreshCalls = 0;
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        refreshCalls += 1;
        return Promise.resolve(json(200, { accessToken: '', refreshToken: '' }));
      }
      // First hit per path 401s, the retry succeeds.
      const attempt = fetchMock.mock.calls.filter((c) => String(c[0]) === url).length;
      return Promise.resolve(
        attempt <= 1 ? json(401, { code: 'UNAUTHENTICATED' }) : json(200, { ok: url }),
      );
    });
    const results = await Promise.all([apiFetch('/a'), apiFetch('/b'), apiFetch('/c')]);
    expect(refreshCalls).toBe(1);
    // All three requests actually retried and resolved (not just a single shared
    // refresh count) — each carries its own path back from the retried call.
    expect(results).toEqual([
      { ok: `${API_BASE_URL}/a` },
      { ok: `${API_BASE_URL}/b` },
      { ok: `${API_BASE_URL}/c` },
    ]);
  });

  it('a failed refresh propagates the original 401', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' }))
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' })); // refresh rejected
    await expect(apiFetch('/venues')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2); // no retry after failed refresh
  });

  it('auth endpoints themselves are never intercepted (no recursion)', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { code: 'AUTH_INVALID_CREDENTIALS' }));
    await expect(apiFetch('/auth/login', { method: 'POST', body: {} })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('change-password rides the access token (not a dedicated auth credential) — still refreshed on 401', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' })) // POST /auth/change-password
      .mockResolvedValueOnce(json(200, { accessToken: '', refreshToken: '' })) // POST /auth/refresh
      .mockResolvedValueOnce(json(200, {})); // retried POST
    const result = await apiFetch('/auth/change-password', {
      method: 'POST',
      body: { oldPassword: 'a', newPassword: 'b' },
    });
    expect(result).toEqual({});
    expect(fetchMock.mock.calls[1]?.[0]).toContain('/auth/refresh');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('serialises the refresh across tabs via the Web Locks API when available', async () => {
    const locksRequest = vi.fn((_name: string, callback: (lock: Lock | null) => Promise<boolean>) =>
      callback(null),
    );
    vi.stubGlobal('navigator', { ...navigator, locks: { request: locksRequest } });

    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' }))
      .mockResolvedValueOnce(json(200, { accessToken: '', refreshToken: '' }))
      .mockResolvedValueOnce(json(200, [{ id: 'v1' }]));
    const result = await apiFetch<{ id: string }[]>('/venues');

    expect(result).toEqual([{ id: 'v1' }]);
    expect(locksRequest).toHaveBeenCalledWith('klopino-auth-refresh', expect.any(Function));
  });
});
