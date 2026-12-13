import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import { AuthError } from './errors';
import { RbacGuard } from './rbac.guard';
import type { Principal, StaffRole } from './principal';

function ctxFor(
  principal: Principal | undefined,
  originalUrl = '/x',
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ principal, method: 'GET', originalUrl }),
    }),
    getHandler: () => null,
    getClass: () => null,
  } as unknown as ExecutionContext;
}

const warnCalls: unknown[] = [];
const loggerStub = {
  setContext: () => undefined,
  warn: (payload: unknown) => {
    warnCalls.push(payload);
  },
} as unknown as PinoLogger;

const staff = (role: StaffRole): Principal => ({
  kind: 'STAFF',
  userId: 'u',
  chainId: 'c',
  role,
  ctx: { role: 'CHAIN_OWNER', chainId: 'c' },
});
const buyer: Principal = { kind: 'BUYER', buyerId: 'b', status: 'ACTIVE' };

function guard(roles: string[] | undefined): RbacGuard {
  return new RbacGuard(
    {
      getAllAndOverride: () => roles,
    } as unknown as Reflector,
    loggerStub,
  );
}

describe('RbacGuard', () => {
  it('allows when no @Roles is set (route only needs authN)', () => {
    expect(guard(undefined).canActivate(ctxFor(buyer))).toBe(true);
  });

  it('allows a CHAIN_OWNER on a CHAIN_OWNER route', () => {
    expect(
      guard(['CHAIN_OWNER']).canActivate(ctxFor(staff('CHAIN_OWNER'))),
    ).toBe(true);
  });

  it('denies VENUE_STAFF on a CHAIN_OWNER route', () => {
    expect(() =>
      guard(['CHAIN_OWNER']).canActivate(ctxFor(staff('VENUE_STAFF'))),
    ).toThrow(AuthError);
  });

  it('the denial log NEVER carries the query string (PII like ?q=email stays out of logs)', () => {
    warnCalls.length = 0;
    expect(() =>
      guard(['ADMIN']).canActivate(
        ctxFor(buyer, '/admin/buyers?q=ana%40example.com'),
      ),
    ).toThrow(AuthError);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({ path: '/admin/buyers' });
    expect(JSON.stringify(warnCalls[0])).not.toContain('ana');
  });

  it('denies a buyer on a staff route and vice-versa', () => {
    expect(() => guard(['CHAIN_OWNER']).canActivate(ctxFor(buyer))).toThrow(
      AuthError,
    );
    expect(() =>
      guard(['BUYER']).canActivate(ctxFor(staff('CHAIN_OWNER'))),
    ).toThrow(AuthError);
  });
});
