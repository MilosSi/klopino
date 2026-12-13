import { reqLogSerializer, resLogSerializer } from './req-log-serializer';

describe('reqLogSerializer (no PII in logs — query/params never reach log lines)', () => {
  it('strips the query string from url AND drops the query/params fields entirely', () => {
    const result = reqLogSerializer({
      id: 'r1',
      method: 'GET',
      url: '/admin/buyers?q=ana%40example.com&page=2',
      query: { q: 'ana@example.com', page: '2' },
      params: { path: ['admin', 'buyers'] },
      headers: { host: 'x' },
      remoteAddress: '127.0.0.1',
      remotePort: 1234,
    });
    expect(result).toEqual({
      id: 'r1',
      method: 'GET',
      url: '/admin/buyers',
      headers: { host: 'x' },
      remoteAddress: '127.0.0.1',
      remotePort: 1234,
    });
    expect('query' in result).toBe(false);
    expect('params' in result).toBe(false);
    expect(JSON.stringify(result)).not.toContain('ana');
  });

  it('leaves a query-less url untouched', () => {
    const result = reqLogSerializer({ url: '/chains/abc/settings' });
    expect(result.url).toBe('/chains/abc/settings');
  });

  it('leaves a non-string url untouched (defensive)', () => {
    const result = reqLogSerializer({ url: undefined });
    expect(result.url).toBeUndefined();
  });

  it('an unrelated future field pino-http might add is excluded by default (whitelist, not blacklist)', () => {
    const result = reqLogSerializer({
      url: '/x',
      someFutureField: 'sensitive-value',
    });
    expect(JSON.stringify(result)).not.toContain('sensitive-value');
  });
});

describe('resLogSerializer', () => {
  it('logs the status code only — never response headers such as Set-Cookie', () => {
    const out = resLogSerializer({
      statusCode: 204,
      headers: {
        'set-cookie': [
          'access_token=secret-access; HttpOnly',
          'refresh_token=secret-refresh',
        ],
        'x-request-id': 'abc',
      },
    });
    expect(out).toEqual({ statusCode: 204 });
    expect(JSON.stringify(out)).not.toContain('secret');
  });
});
