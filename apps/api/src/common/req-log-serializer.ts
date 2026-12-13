import { stripQueryString } from './strip-query';

/**
 * pino `req` serializer: WHITELISTS the fields safe to log, rather than
 * blacklisting the unsafe ones — so a field pino-http adds in a future
 * version is excluded by default, not opted out per call site (CLAUDE.md:
 * masking is structural, not per-call-site discipline).
 *
 * Two separate PII carriers must both be handled, not just one:
 *  - `url` — pino-http populates this from `req.originalUrl`, WITH the query
 *    string attached (admin search embeds buyer PII in `?q=email/phone`).
 *  - `query`/`params` — pino-http's default req serializer ALSO emits these
 *    as their own structured fields alongside `url`. Stripping only `url`
 *    left `query` untouched: measured live, `?q=marko.kovac` still reached
 *    logs as `"query":{"q":"marko.kovac"}` even though `url` was clean.
 */
export function reqLogSerializer(
  req: { url?: unknown } & Record<string, unknown>,
): Record<string, unknown> {
  return {
    id: req.id,
    method: req.method,
    url: typeof req.url === 'string' ? stripQueryString(req.url) : req.url,
    headers: req.headers,
    remoteAddress: req.remoteAddress,
    remotePort: req.remotePort,
  };
}

/**
 * pino `res` serializer: the status code only. pino-http's default logs every
 * response header, which includes `Set-Cookie` with the staff session tokens
 * on every sign-in and refresh.
 */
export function resLogSerializer(
  res: { statusCode?: unknown } & Record<string, unknown>,
): {
  statusCode: unknown;
} {
  return { statusCode: res.statusCode };
}
