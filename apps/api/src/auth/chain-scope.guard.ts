import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { stripQueryString } from '../common/strip-query';
import type { RequestWithPrincipal } from './principal';

/** Strict RFC-4122-shaped UUID — matches `@so/db` id generation (UUIDv7 too). */
const UUID_SHAPE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * authz: enforce that the `:chainId` route param IS the caller's own chain.
 * These routes are CHAIN_OWNER-only via `@Roles` (RbacGuard already checked the
 * role); this guard additionally proves the session's chain is the addressed
 * chain, replacing the old hand-rolled `if (user.chainId !== chainId)` checks
 * with a logged denial — the same IDOR alarm bell RbacGuard rings for role
 * mismatches. Fail-closed: ADMIN is platform-scoped (`chainId` is never set for
 * an ADMIN principal), so an ADMIN does NOT pass here either — only a matching
 * STAFF principal does; a route with NO `:chainId` param at all is denied too —
 * this guard is the SOLE authz layer for the invoice + performance routes, so a
 * future route reached without a chain in the path must not silently pass by
 * accident. Runs after the global JwtAuthGuard/RbacGuard, because
 * controller-bound guards run last in Nest's guard resolution order.
 */
@Injectable()
export class ChainScopeGuard implements CanActivate {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(ChainScopeGuard.name);
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<Request & RequestWithPrincipal>();
    // Express 5 types a route param as `string | string[]` (repeated params);
    // a `:chainId` route only ever produces one — treat anything else as
    // absent (fail-closed) rather than risk a type-unsafe comparison.
    const rawChainId = req.params?.chainId;
    const targetChainId =
      typeof rawChainId === 'string' ? rawChainId : undefined;

    // Malformed id: a non-UUID string can never equal a chains.id, and
    // ParseUUIDPipe rejects the request with 400 before the handler runs — so
    // deferring here is a syntax verdict, not an existence oracle. It leaks
    // nothing, keeps these routes consistent with the sibling :id/:venueId
    // params (also pipe-validated, also 400 on garbage), and stops unbounded
    // attacker-controlled strings from flooding the authz.denied alert channel.
    if (targetChainId !== undefined && !UUID_SHAPE_RE.test(targetChainId)) {
      return true;
    }

    const { principal } = req;
    const sessionChainId =
      principal?.kind === 'STAFF' ? principal.chainId.trim() : '';
    if (
      targetChainId !== undefined &&
      sessionChainId !== '' &&
      sessionChainId === targetChainId
    ) {
      return true;
    }

    // Structured authz-denial log (the IDOR alarm bell): who tried what chain.
    // `principalId`/`role` are OMITTED (not merely `undefined`) when there is
    // no principal — an absent key reads cleanly in log queries/alert rules.
    this.logger.warn(
      {
        event: 'authz.denied',
        reason: 'chain_mismatch',
        ...(principal
          ? {
              principalId:
                principal.kind === 'BUYER'
                  ? principal.buyerId
                  : principal.userId,
              role: principal.kind === 'BUYER' ? 'BUYER' : principal.role,
            }
          : {}),
        targetChainId,
        method: req.method,
        // Query strings can carry PII — never logged (see RbacGuard).
        path: stripQueryString(req.originalUrl),
      },
      'authz denied',
    );
    throw new NotFoundException();
  }
}
