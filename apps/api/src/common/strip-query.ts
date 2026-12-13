/**
 * Query strings carry PII on admin search routes (`?q=email-or-phone`), so no
 * log line may ever include one — CLAUDE.md: masking is structural, not
 * per-call-site discipline. Used by the pino `req` serializer and the RBAC
 * denial log.
 */
export function stripQueryString(url: string): string {
  const cut = url.indexOf('?');
  return cut === -1 ? url : url.slice(0, cut);
}
