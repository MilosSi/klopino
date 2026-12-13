import { requestIdFrom } from './request-id';

describe('requestIdFrom', () => {
  it('honours a well-formed incoming X-Request-Id', () => {
    expect(requestIdFrom('3f1c2a9e-1b2c-4d5e-8f90-1234567890ab')).toBe(
      '3f1c2a9e-1b2c-4d5e-8f90-1234567890ab',
    );
    expect(requestIdFrom('edge.req_42')).toBe('edge.req_42');
  });

  it('replaces a missing, oversized or malformed id with a fresh UUID', () => {
    const uuid = /^[0-9a-f-]{36}$/;
    expect(requestIdFrom(undefined)).toMatch(uuid);
    expect(requestIdFrom('')).toMatch(uuid);
    expect(requestIdFrom('x'.repeat(65))).toMatch(uuid);
    // Newlines would forge log lines in any line-oriented sink.
    expect(requestIdFrom('abc\n{"level":50,"msg":"forged"}')).toMatch(uuid);
    expect(requestIdFrom(['a', 'b'])).toMatch(uuid);
  });
});
