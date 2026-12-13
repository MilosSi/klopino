import { randomUUID } from 'node:crypto';

// Echoed into every log line and the response header, so an incoming value is
// only honoured when it is short and made of safe characters.
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** The incoming X-Request-Id when well-formed, otherwise a fresh UUID. */
export function requestIdFrom(header: string | string[] | undefined): string {
  return typeof header === 'string' && SAFE_REQUEST_ID.test(header)
    ? header
    : randomUUID();
}
