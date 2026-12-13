import type { ExecutionContext } from '@nestjs/common';
import { NotFoundException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import { ChainScopeGuard } from './chain-scope.guard';
import type { Principal, StaffRole } from './principal';

// Real UUID-shaped ids: since the guard now defers non-UUID params to
// ParseUUIDPipe (returns true without logging), every fixture that exercises
// the comparison/denial path must be UUID-shaped, or it would short-circuit
// through the shape check instead.
const CHAIN_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const CHAIN_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

function ctxFor(
  principal: Principal | undefined,
  params: Record<string, string> | undefined,
  originalUrl = '/x',
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ principal, params, method: 'GET', originalUrl }),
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

const staff = (role: StaffRole, chainId: string): Principal => ({
  kind: 'STAFF',
  userId: 'u',
  chainId,
  role,
  ctx:
    role === 'ADMIN'
      ? { role: 'ADMIN' }
      : role === 'CHAIN_OWNER'
        ? { role: 'CHAIN_OWNER', chainId }
        : { role, venueIds: [] },
});
const buyer: Principal = { kind: 'BUYER', buyerId: 'b', status: 'ACTIVE' };

function guard(): ChainScopeGuard {
  return new ChainScopeGuard(loggerStub);
}

describe('ChainScopeGuard', () => {
  beforeEach(() => {
    warnCalls.length = 0;
  });

  it('allows a CHAIN_OWNER whose session chain matches the :chainId param', () => {
    expect(
      guard().canActivate(
        ctxFor(staff('CHAIN_OWNER', CHAIN_A), { chainId: CHAIN_A }),
      ),
    ).toBe(true);
    expect(warnCalls).toHaveLength(0);
  });

  it('denies (404) and logs a chain_mismatch denial for a foreign chain', () => {
    expect(() =>
      guard().canActivate(
        ctxFor(staff('CHAIN_OWNER', CHAIN_A), { chainId: CHAIN_B }),
      ),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
      principalId: 'u',
      role: 'CHAIN_OWNER',
      targetChainId: CHAIN_B,
      method: 'GET',
      path: '/x',
    });
  });

  it('denies an ADMIN principal (platform-scoped, never chain-scoped — pinned per docblock)', () => {
    expect(() =>
      guard().canActivate(ctxFor(staff('ADMIN', ''), { chainId: CHAIN_A })),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
      role: 'ADMIN',
      targetChainId: CHAIN_A,
    });
  });

  it('denies a buyer principal (unreachable in production — RbacGuard/JwtAuthGuard answer first; here as defense in depth)', () => {
    expect(() =>
      guard().canActivate(ctxFor(buyer, { chainId: CHAIN_A })),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
      principalId: 'b',
      role: 'BUYER',
      targetChainId: CHAIN_A,
    });
  });

  it('denies when there is no principal at all (unreachable in production — JwtAuthGuard answers first; here as defense in depth)', () => {
    expect(() =>
      guard().canActivate(ctxFor(undefined, { chainId: CHAIN_A })),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    const payload = warnCalls[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
      targetChainId: CHAIN_A,
    });
    // No principal → no identity to report; the keys must be absent, not
    // merely `undefined` (a vacuous toMatchObject would pass either way).
    expect('principalId' in payload).toBe(false);
    expect('role' in payload).toBe(false);
  });

  it('denies a STAFF principal with a blank session chainId (VENUE_OWNER/STAFF are not chain-scoped)', () => {
    expect(() =>
      guard().canActivate(
        ctxFor(staff('VENUE_OWNER', ''), { chainId: CHAIN_A }),
      ),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
      role: 'VENUE_OWNER',
      targetChainId: CHAIN_A,
    });
  });

  it('denies a CHAIN_OWNER whose session chainId is whitespace-padded around a DIFFERENT chain (no implicit trim on the comparison itself masking a real mismatch)', () => {
    expect(() =>
      guard().canActivate(
        ctxFor(staff('CHAIN_OWNER', `  ${CHAIN_B}  `), { chainId: CHAIN_A }),
      ),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
      role: 'CHAIN_OWNER',
      targetChainId: CHAIN_A,
    });
  });

  it('denies (fail-closed) and logs when params carries no :chainId key (empty params object)', () => {
    expect(() => guard().canActivate(ctxFor(buyer, {}))).toThrow(
      NotFoundException,
    );
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
    });
  });

  it('denies (fail-closed) and logs when req.params is absent entirely', () => {
    expect(() =>
      guard().canActivate(ctxFor(staff('CHAIN_OWNER', CHAIN_A), undefined)),
    ).toThrow(NotFoundException);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]).toMatchObject({
      event: 'authz.denied',
      reason: 'chain_mismatch',
    });
  });

  it("allows without logging when the :chainId param is not UUID-shaped (defers to ParseUUIDPipe's 400)", () => {
    expect(
      guard().canActivate(
        ctxFor(staff('CHAIN_OWNER', CHAIN_A), { chainId: 'not-a-uuid' }),
      ),
    ).toBe(true);
    expect(warnCalls).toHaveLength(0);
  });

  it('never logs the query string (PII stays out of logs)', () => {
    expect(() =>
      guard().canActivate(
        ctxFor(
          staff('CHAIN_OWNER', CHAIN_A),
          { chainId: CHAIN_B },
          `/chains/${CHAIN_B}/performance?q=ana%40example.com`,
        ),
      ),
    ).toThrow(NotFoundException);
    expect(warnCalls[0]).toMatchObject({
      path: `/chains/${CHAIN_B}/performance`,
    });
    expect(JSON.stringify(warnCalls[0])).not.toContain('ana');
  });
});
