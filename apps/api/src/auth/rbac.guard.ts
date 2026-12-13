import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { stripQueryString } from '../common/strip-query';
import { AuthError } from './errors';
import {
  ROLES_KEY,
  type PrincipalRole,
  type RequestWithPrincipal,
} from './principal';

/** authz: enforce @Roles. Runs after JwtAuthGuard (principal is attached). */
@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RbacGuard.name);
  }

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<PrincipalRole[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!roles || roles.length === 0) return true; // authN-only route

    const req = context
      .switchToHttp()
      .getRequest<Request & RequestWithPrincipal>();
    const { principal } = req;
    if (!principal) throw new AuthError('UNAUTHENTICATED');
    const actual: PrincipalRole =
      principal.kind === 'BUYER' ? 'BUYER' : principal.role;
    if (!roles.includes(actual)) {
      // Structured authz-denial log (the IDOR alarm bell): who tried what.
      // `reason` lets this and ChainScopeGuard's chain_mismatch be faceted by
      // one query.
      this.logger.warn(
        {
          event: 'authz.denied',
          reason: 'role_mismatch',
          principalId:
            principal.kind === 'BUYER' ? principal.buyerId : principal.userId,
          role: actual,
          requiredRoles: roles,
          method: req.method,
          // Query strings can carry PII (admin ?q=email/phone) — never logged.
          path: stripQueryString(req.originalUrl),
        },
        'authz denied',
      );
      throw new AuthError('FORBIDDEN');
    }
    return true;
  }
}
