import type { AuthTokensResponse } from '@so/contracts';
import { deleteItem, getItem, setItem } from './storage';

/**
 * Buyer API client. The access token lives in memory only; the refresh
 * token is persisted via `./storage` (OS keychain on native; localStorage only
 * in the web dev preview — never AsyncStorage on device). A 401 triggers
 * ONE refresh rotation shared by all in-flight requests, then a single
 * retry. Only a refresh the server rejects (400/401/403) ends the session; a
 * throttle, a server fault or no network keeps the stored token for a later
 * retry. Errors surface as a stable code the UI translates via i18n.
 */

const REFRESH_KEY = 'so.refreshToken';
const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

let accessToken: string | null = null;
// Single-flight guard: concurrent 401s share one /auth/refresh call.
let refreshPromise: Promise<string | null> | null = null;

type Listener = (authed: boolean) => void;
const listeners = new Set<Listener>();

/** Subscribe to auth-state changes (login / logout / failed refresh). */
export function onAuthChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(authed: boolean): void {
  for (const fn of listeners) fn(authed);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(code ?? `HTTP ${status}`);
    this.name = 'ApiError';
  }
}

export interface FetchOpts {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export async function setSession(tokens: AuthTokensResponse): Promise<void> {
  accessToken = tokens.accessToken;
  await setItem(REFRESH_KEY, tokens.refreshToken);
  emit(true);
}

export async function clearSession(): Promise<void> {
  accessToken = null;
  await deleteItem(REFRESH_KEY);
  emit(false);
}

export type SessionRestore = 'authed' | 'signed-out' | 'offline';

/**
 * Restore a session on cold start by rotating the stored refresh token.
 * 'offline' = a token is stored but could not be checked (no network, server
 * fault); the user stays signed in and the next request retries the rotation.
 */
export async function loadSession(): Promise<SessionRestore> {
  const refresh = await getItem(REFRESH_KEY);
  if (!refresh) return 'signed-out';
  if ((await rotate(refresh)) !== null) return 'authed';
  return (await getItem(REFRESH_KEY)) ? 'offline' : 'signed-out';
}

/**
 * Sign out: ask the API to revoke the refresh token, then forget it locally.
 * Local credentials are cleared even if revocation fails (offline): the token
 * then simply expires server-side at the end of its lifetime.
 */
export async function logout(): Promise<void> {
  const refresh = await getItem(REFRESH_KEY);
  try {
    if (refresh) {
      await fetch(`${BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: refresh }),
      });
    }
  } catch {
    // Unreachable API: nothing to revoke against; still sign out locally.
  } finally {
    await clearSession();
  }
}

// What POST /auth/refresh answers when the token itself is invalid, reused,
// expired or malformed — the only outcomes that end a stored session.
const TOKEN_REJECTED = new Set([400, 401, 403]);

function request(path: string, opts: FetchOpts, access: string | null): Promise<Response> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(access ? { authorization: `Bearer ${access}` } : {}),
    ...(opts.headers ?? {}),
  };
  const init: RequestInit = { method: opts.method ?? 'GET', headers };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  return fetch(`${BASE_URL}${path}`, init);
}

function rotate(refresh: string): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = doRotate(refresh).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function doRotate(refresh: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    });
  } catch {
    // Network failure (offline / API unreachable) is NOT a rejected token:
    // report "no access right now" but KEEP the stored refresh token so the
    // next cold start / 401 retry can succeed once the network is back.
    return null;
  }
  if (!res.ok) {
    if (TOKEN_REJECTED.has(res.status)) await clearSession();
    return null;
  }
  const tokens = (await res.json()) as AuthTokensResponse;
  accessToken = tokens.accessToken;
  await setItem(REFRESH_KEY, tokens.refreshToken);
  emit(true);
  return accessToken;
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status >= 200 && res.status < 300) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }
  let code: string | undefined;
  try {
    const body = (await res.json()) as { code?: string };
    code = body?.code;
  } catch {
    code = undefined;
  }
  throw new ApiError(res.status, code);
}

export async function apiFetch<T>(path: string, opts: FetchOpts = {}): Promise<T> {
  let res = await request(path, opts, accessToken);
  if (res.status === 401) {
    const refresh = await getItem(REFRESH_KEY);
    if (!refresh) {
      await clearSession();
      throw new ApiError(401);
    }
    const newAccess = await rotate(refresh);
    if (!newAccess) throw new ApiError(401);
    res = await request(path, opts, newAccess);
  }
  return handle<T>(res);
}
