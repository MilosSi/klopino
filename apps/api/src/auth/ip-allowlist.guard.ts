import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../config/env';
import { AuthError } from './errors';
import type { RequestWithPrincipal } from './principal';

/**
 * ADMIN_IP_ALLOWLIST (empty = off): when set, an ADMIN session is only usable
 * from the listed client addresses — on every route, including shared ones
 * like /users, not just the /admin controllers. Registered globally after
 * JwtAuthGuard, which attaches the principal. Behind a reverse proxy this
 * relies on TRUST_PROXY so req.ip is the real client address.
 */
@Injectable()
export class IpAllowlistGuard implements CanActivate {
  private readonly allowlist: readonly string[];

  constructor(private readonly config: ConfigService<Env, true>) {
    this.allowlist = this.config.get('ADMIN_IP_ALLOWLIST', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    if (this.allowlist.length === 0) return true;

    const req = context
      .switchToHttp()
      .getRequest<Request & RequestWithPrincipal>();
    const principal = req.principal;
    if (principal?.kind !== 'STAFF' || principal.role !== 'ADMIN') return true;

    if (req.ip !== undefined && this.allowlist.includes(req.ip)) return true;
    throw new AuthError('FORBIDDEN');
  }
}
