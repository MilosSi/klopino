import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AuthError } from './errors';
import { IpAllowlistGuard } from './ip-allowlist.guard';
import type { Principal } from './principal';

const ADMIN: Principal = {
  kind: 'STAFF',
  userId: 'u-admin',
  chainId: '',
  role: 'ADMIN',
  ctx: { role: 'ADMIN' },
} as Principal;
const OWNER: Principal = {
  kind: 'STAFF',
  userId: 'u-owner',
  chainId: 'c1',
  role: 'CHAIN_OWNER',
  ctx: { role: 'CHAIN_OWNER', chainId: 'c1' },
} as Principal;
const BUYER: Principal = { kind: 'BUYER', buyerId: 'b1', status: 'ACTIVE' };

function makeContext(ip: string, principal?: Principal): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ ip, principal }),
    }),
  } as unknown as ExecutionContext;
}

function makeGuard(allowlist: string[]): IpAllowlistGuard {
  const config = { get: () => allowlist } as unknown as ConfigService;
  return new IpAllowlistGuard(config as never);
}

// Runs globally after authentication: it restricts *admin sessions* to the
// allowlisted addresses on every route (admin-only and shared ones alike).
describe('IpAllowlistGuard', () => {
  describe('when the allowlist is empty (unset)', () => {
    it('allows everyone from anywhere', () => {
      const guard = makeGuard([]);
      expect(guard.canActivate(makeContext('1.2.3.4', ADMIN))).toBe(true);
      expect(guard.canActivate(makeContext('99.99.99.99'))).toBe(true);
    });
  });

  describe('when the allowlist is configured', () => {
    const guard = makeGuard(['10.0.0.1', '10.0.0.2']);

    it('allows an admin from a listed IP', () => {
      expect(guard.canActivate(makeContext('10.0.0.1', ADMIN))).toBe(true);
      expect(guard.canActivate(makeContext('10.0.0.2', ADMIN))).toBe(true);
    });

    it('rejects an admin from an unlisted IP with AuthError FORBIDDEN', () => {
      expect(() => guard.canActivate(makeContext('10.0.0.3', ADMIN))).toThrow(
        AuthError,
      );
      expect(() =>
        guard.canActivate(makeContext('192.168.1.1', ADMIN)),
      ).toThrow(expect.objectContaining({ reason: 'FORBIDDEN' }));
    });

    it('does not restrict non-admin staff, buyers or unauthenticated routes', () => {
      expect(guard.canActivate(makeContext('192.168.1.1', OWNER))).toBe(true);
      expect(guard.canActivate(makeContext('192.168.1.1', BUYER))).toBe(true);
      expect(guard.canActivate(makeContext('192.168.1.1'))).toBe(true);
    });
  });
});
