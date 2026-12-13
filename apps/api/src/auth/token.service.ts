import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jwt from 'jsonwebtoken';
import type { RefreshSubjectKind } from '@so/domain';
import type { Env } from '../config/env';

export interface AccessClaims {
  readonly sub: string;
  readonly kind: RefreshSubjectKind;
}

/** Signs/verifies the short-lived access JWT (HS256). Refresh tokens are opaque (RefreshService). */
@Injectable()
export class TokenService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  signAccess(claims: AccessClaims): string {
    const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
    const ttl = this.config.get('JWT_ACCESS_TTL', { infer: true });
    return jwt.sign(claims, secret, { expiresIn: ttl } as jwt.SignOptions);
  }

  /** Throws (jsonwebtoken) on invalid/expired/forged tokens. */
  verifyAccess(token: string): AccessClaims {
    const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
    // Pin the algorithm to HS256 (the default signAccess uses). Without this a
    // token forged with {alg:'none'} or another alg could otherwise be accepted.
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof decoded === 'string')
      throw new Error('unexpected token payload');
    const { sub, kind } = decoded as jwt.JwtPayload & Partial<AccessClaims>;
    if (typeof sub !== 'string' || (kind !== 'USER' && kind !== 'BUYER')) {
      throw new Error('malformed access claims');
    }
    return { sub, kind };
  }
}
