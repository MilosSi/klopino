import { ConfigService } from '@nestjs/config';
import jwt from 'jsonwebtoken';
import type { Env } from '../config/env';
import { TokenService } from './token.service';

function svc(ttl = '15m'): TokenService {
  const config = {
    get: (k: string, _opts?: { infer: true }) =>
      ({ JWT_ACCESS_SECRET: 'x'.repeat(32), JWT_ACCESS_TTL: ttl })[k],
  } as unknown as ConfigService<Env, true>;
  return new TokenService(config);
}

describe('TokenService', () => {
  it('signs and verifies an access token round-trip', () => {
    const s = svc();
    const token = s.signAccess({ sub: 'u1', kind: 'USER' });
    expect(s.verifyAccess(token)).toMatchObject({ sub: 'u1', kind: 'USER' });
  });

  it('rejects a forged/garbage token', () => {
    expect(() => svc().verifyAccess('not.a.jwt')).toThrow();
  });

  it('rejects an expired token', () => {
    const token = svc('-1s').signAccess({ sub: 'u1', kind: 'BUYER' });
    expect(() => svc().verifyAccess(token)).toThrow();
  });

  it('rejects a token signed with a different secret', () => {
    const forged = jwt.sign(
      { sub: 'u1', kind: 'USER' },
      'a-completely-different-secret-0123456789',
      { expiresIn: '15m' } as jwt.SignOptions,
    );
    expect(() => svc().verifyAccess(forged)).toThrow();
  });

  it('rejects a token signed with a non-HS256 algorithm (alg pinning)', () => {
    // Same secret, but HS384 instead of the pinned HS256 — must be refused.
    const forged = jwt.sign({ sub: 'u1', kind: 'USER' }, 'x'.repeat(32), {
      algorithm: 'HS384',
      expiresIn: '15m',
    } as jwt.SignOptions);
    expect(() => svc().verifyAccess(forged)).toThrow();
  });

  it('rejects an unsigned {alg:"none"} token', () => {
    const unsigned = jwt.sign({ sub: 'u1', kind: 'USER' }, '', {
      algorithm: 'none',
    } as jwt.SignOptions);
    expect(() => svc().verifyAccess(unsigned)).toThrow();
  });
});
