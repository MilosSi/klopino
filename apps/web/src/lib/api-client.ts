/**
 * Minimal structural view of a Zod schema's `parse`. The web app doesn't depend
 * on `zod` directly (it goes through `@so/contracts`); this avoids importing the
 * package while still typing schema-validated responses.
 */
interface ParseSchema<T> {
  parse(data: unknown): T;
}

/** API base URL — overridable per environment, defaults to the local API. */
export const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

/**
 * Typed transport error. The API never returns raw messages — only a stable
 * `code` (e.g. `AUTH_INVALID_CREDENTIALS`) plus a `requestId` for tracing.
 * Frontends translate `code` via i18n; they never display `message`.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;

  constructor(code: string, status: number, requestId?: string) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

interface ApiFetchOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Optional Zod schema to validate (and type) the response body. */
  schema?: ParseSchema<T>;
}

interface ApiErrorBody {
  code?: unknown;
  requestId?: unknown;
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  return typeof value === 'object' && value !== null;
}

/** Shared non-2xx → typed {@link ApiError} mapping for both apiFetch and apiFetchBlob. */
async function throwApiError(response: Response): Promise<never> {
  let code = 'UNKNOWN';
  let requestId: string | undefined;
  try {
    const parsed: unknown = await response.json();
    if (isErrorBody(parsed)) {
      if (typeof parsed.code === 'string') code = parsed.code;
      if (typeof parsed.requestId === 'string') requestId = parsed.requestId;
    }
  } catch {
    // No/invalid JSON body — keep the default code.
  }
  throw new ApiError(code, response.status, requestId);
}

// Single-flight guard: concurrent 401s in THIS tab share one POST
// /auth/refresh. Mirrors the mobile client (apps/mobile/src/lib/api-client.ts)
// — cookie carrier here.
let refreshPromise: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    const flight = (): Promise<boolean> =>
      fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      }).then((res) => res.ok);
    // Web Locks serialises refreshes ACROSS TABS: two tabs 401-ing in the same
    // window would otherwise both rotate the SAME refresh cookie concurrently
    // — the API's atomic claim treats the loser as token reuse and revokes the
    // whole family (both tabs logged out). Under the lock, the loser runs
    // after the winner and — sharing the same cookie jar — sends the NEW
    // cookie, so its rotation is legal. Falls back to a plain call where locks
    // are unavailable (insecure-context dev, jsdom).
    refreshPromise = (
      typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('klopino-auth-refresh', flight)
        : flight()
    )
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/**
 * Auth endpoints carry their own credential — refreshing them would recurse.
 * `change-password` is the one exception: it rides the ACCESS token behind
 * the JWT guard (not a dedicated auth credential), so it must stay eligible
 * for the 401-refresh-retry — otherwise a form left open past the 15 min
 * access-token TTL gets stuck.
 */
const isAuthPath = (path: string): boolean =>
  path.startsWith('/auth/') && !path.startsWith('/auth/change-password');

/**
 * The single typed fetch wrapper for the venue web area. Prepends the base URL,
 * always sends the session cookie, JSON-encodes the body, and turns any non-2xx
 * into a typed {@link ApiError}. On 204/empty responses returns `undefined`.
 *
 * A 401 on a non-auth path triggers one single-flight `/auth/refresh` + one
 * retry of the original request — the access token likely just expired (15
 * min TTL) while a persistent refresh cookie sits right there. A failed
 * refresh falls through to the original 401 so callers/guards redirect to
 * /login.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions<T> = {}): Promise<T> {
  const { method = 'GET', body, schema } = options;

  const run = (): Promise<Response> =>
    fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  let response = await run();
  if (response.status === 401 && !isAuthPath(path)) {
    if (await refreshSession()) response = await run();
  }

  if (!response.ok) return throwApiError(response);

  // 204 No Content (and other empty bodies) — nothing to parse.
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  if (text.length === 0) return undefined as T;

  const data: unknown = JSON.parse(text);
  if (schema) return schema.parse(data);
  return data as T;
}

/**
 * Authenticated binary GET (invoice PDFs). Same base URL, cookie,
 * 401-refresh-retry and error contract as {@link apiFetch}, but the body
 * stays a Blob.
 */
export async function apiFetchBlob(path: string): Promise<Blob> {
  const run = (): Promise<Response> =>
    fetch(`${API_BASE_URL}${path}`, {
      credentials: 'include',
    });

  let response = await run();
  if (response.status === 401 && !isAuthPath(path)) {
    if (await refreshSession()) response = await run();
  }

  if (!response.ok) return throwApiError(response);
  return response.blob();
}

/**
 * Download an authenticated API file via blob + object URL (the app's CSV
 * export precedent — a plain <a href> cannot carry the session for a 401-safe
 * download in all browsers, and the API name in Content-Disposition is not
 * CORS-exposed, so the caller passes the filename it already knows).
 */
export async function downloadApiFile(path: string, filename: string): Promise<void> {
  const blob = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
