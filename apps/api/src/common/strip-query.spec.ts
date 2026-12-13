import { stripQueryString } from './strip-query';

describe('stripQueryString (no PII in logs — query strings never reach log lines)', () => {
  it('drops the query string, keeping the path', () => {
    expect(stripQueryString('/admin/buyers?q=ana%40example.com&page=2')).toBe(
      '/admin/buyers',
    );
  });

  it('leaves a query-less url untouched', () => {
    expect(stripQueryString('/admin/buyers')).toBe('/admin/buyers');
  });

  it('handles an empty string', () => {
    expect(stripQueryString('')).toBe('');
  });

  it('drops everything after the FIRST ? (no re-parsing surprises)', () => {
    expect(stripQueryString('/x?a=1?b=2')).toBe('/x');
  });
});
