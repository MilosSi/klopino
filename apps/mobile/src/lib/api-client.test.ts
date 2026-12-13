import * as SecureStore from 'expo-secure-store';
import { apiFetch, ApiError, clearSession, loadSession, logout, setSession } from './api-client';

jest.mock('expo-secure-store');

const mockStore = SecureStore as jest.Mocked<typeof SecureStore>;

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('apiFetch (bearer + 401 refresh rotation)', () => {
  let store: Record<string, string>;

  beforeEach(async () => {
    store = {};
    mockStore.getItemAsync.mockImplementation(async (k) => store[k] ?? null);
    mockStore.setItemAsync.mockImplementation(async (k, v) => {
      store[k] = v;
    });
    mockStore.deleteItemAsync.mockImplementation(async (k) => {
      delete store[k];
    });
    global.fetch = jest.fn();
    await setSession({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  it('attaches the bearer access token and returns the JSON body', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(jsonResponse(200, { id: 'x' }));
    const out = await apiFetch<{ id: string }>('/me');
    expect(out).toEqual({ id: 'x' });
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers.authorization).toBe('Bearer access-1');
  });

  it('on 401 rotates the refresh token and retries once with the new access', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonResponse(401, {})) // first call: expired access
      .mockResolvedValueOnce(
        jsonResponse(201, { accessToken: 'access-2', refreshToken: 'refresh-2' }),
      ) // /auth/refresh
      .mockResolvedValueOnce(jsonResponse(200, { id: 'y' })); // retry succeeds

    const out = await apiFetch<{ id: string }>('/me');
    expect(out).toEqual({ id: 'y' });

    // The rotated refresh token was persisted; the retry used the new access.
    expect(store['so.refreshToken']).toBe('refresh-2');
    const retryInit = (global.fetch as jest.Mock).mock.calls[2][1];
    expect(retryInit.headers.authorization).toBe('Bearer access-2');
  });

  it('coalesces concurrent 401s into a SINGLE refresh call', async () => {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(201, { accessToken: 'access-2', refreshToken: 'refresh-2' });
      }
      const auth = (init.headers as Record<string, string>).authorization;
      return auth === 'Bearer access-1' ? jsonResponse(401, {}) : jsonResponse(200, { ok: true });
    });

    const [a, b] = await Promise.all([apiFetch('/a'), apiFetch('/b')]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });

    const refreshCalls = fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/auth/refresh'));
    expect(refreshCalls).toHaveLength(1);
  });

  it('throws ApiError(401) and clears the session when refresh fails', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonResponse(401, {}))
      .mockResolvedValueOnce(jsonResponse(401, {})); // refresh rejected

    await expect(apiFetch('/me')).rejects.toBeInstanceOf(ApiError);
    expect(store['so.refreshToken']).toBeUndefined();
  });

  it('loadSession survives a network failure: no throw, refresh token KEPT for retry', async () => {
    // Cold start with the API unreachable (offline / dev server down) — the
    // exact crash from the field: fetch rejects, loadSession must not throw
    // and must not burn the stored session (the token is presumably valid).
    (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(loadSession()).resolves.toBe('offline');
    expect(store['so.refreshToken']).toBe('refresh-1');
  });

  it('a network failure during 401 rotation surfaces ApiError(401) but keeps the session', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonResponse(401, {})) // expired access
      .mockRejectedValueOnce(new TypeError('Failed to fetch')); // refresh: network down

    await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401 });
    expect(store['so.refreshToken']).toBe('refresh-1');
  });

  // Only a confirmed rejection of the token (POST /auth/refresh → 400/401/403)
  // ends the session. A throttle or a server fault during a deploy is
  // transient: the stored refresh token must survive it.
  it.each([429, 500, 502, 503])(
    'a %i from /auth/refresh keeps the stored session',
    async (status) => {
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce(jsonResponse(401, {}))
        .mockResolvedValueOnce(jsonResponse(status, {}));
      await expect(apiFetch('/me')).rejects.toBeInstanceOf(ApiError);
      expect(store['so.refreshToken']).toBe('refresh-1');
    },
  );

  it.each([400, 401, 403])('a %i from /auth/refresh ends the session', async (status) => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonResponse(401, {}))
      .mockResolvedValueOnce(jsonResponse(status, {}));
    await expect(apiFetch('/me')).rejects.toBeInstanceOf(ApiError);
    expect(store['so.refreshToken']).toBeUndefined();
  });

  it('loadSession distinguishes a restored, a rejected and an unreachable session', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      jsonResponse(201, { accessToken: 'a', refreshToken: 'r' }),
    );
    await expect(loadSession()).resolves.toBe('authed');
    (global.fetch as jest.Mock).mockResolvedValueOnce(jsonResponse(401, {}));
    await expect(loadSession()).resolves.toBe('signed-out');
  });

  it('logout revokes the refresh token server-side, then clears it locally', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(jsonResponse(204, {}));
    await logout();
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toMatch(/\/auth\/logout$/);
    expect(JSON.parse(init.body)).toEqual({ refreshToken: 'refresh-1' });
    expect(store['so.refreshToken']).toBeUndefined();
  });

  it('logout still clears the local session when the server cannot be reached', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await logout();
    expect(store['so.refreshToken']).toBeUndefined();
  });

  it('maps a non-2xx body to ApiError carrying the stable code', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      jsonResponse(409, { code: 'AUTH_EMAIL_TAKEN' }),
    );
    await expect(apiFetch('/auth/buyer/register', { method: 'POST' })).rejects.toMatchObject({
      status: 409,
      code: 'AUTH_EMAIL_TAKEN',
    });
  });

  afterEach(async () => {
    await clearSession();
  });
});
