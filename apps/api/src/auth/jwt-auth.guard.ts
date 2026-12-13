import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { buyers } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { loadStaffContext } from '../staff/access';
import { AuthError } from './errors';
import type { Principal, RequestWithPrincipal } from './principal';
import { IS_PUBLIC_KEY } from './public.decorator';
import { TokenService } from './token.service';

/** authN: verify the access token, load the LIVE subject, attach the Principal. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Auth is global/on-by-default; @Public() routes opt out (no principal).
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context
      .switchToHttp()
      .getRequest<Request & RequestWithPrincipal>();
    const token = extractToken(req);
    if (!token) throw new AuthError('UNAUTHENTICATED');

    let claims: { sub: string; kind: string };
    try {
      claims = this.tokens.verifyAccess(token);
    } catch {
      throw new AuthError('UNAUTHENTICATED');
    }

    req.principal = await this.resolve(claims.sub, claims.kind);
    return true;
  }

  private async resolve(sub: string, kind: string): Promise<Principal> {
    if (kind === 'BUYER') {
      const [buyer] = await this.db
        .select({ id: buyers.id, status: buyers.status })
        .from(buyers)
        .where(and(eq(buyers.id, sub), notDeleted(buyers)));
      if (!buyer) throw new AuthError('UNAUTHENTICATED');
      return { kind: 'BUYER', buyerId: buyer.id, status: buyer.status };
    }
    // staff: loadStaffContext already filters soft-deleted accounts
    const ctx = await loadStaffContext(this.db, sub);
    if (!ctx) throw new AuthError('UNAUTHENTICATED');
    const chainId = ctx.role === 'CHAIN_OWNER' ? ctx.chainId : '';
    return { kind: 'STAFF', userId: sub, chainId, role: ctx.role, ctx };
  }
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  const cookie = (req.cookies as Record<string, string> | undefined)?.[
    'access_token'
  ];
  return cookie ?? null;
}
