import { Inject, Injectable } from '@nestjs/common';
import type { AuthTokensResponse } from '@so/contracts';
import { users } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { AuthError } from './errors';
import { PasswordService } from './password.service';
import { RefreshService } from './refresh.service';
import { TokenService } from './token.service';

@Injectable()
export class AuthService {
  // A valid argon2id hash of a throwaway string. login() verifies against this
  // when no user matches, so a missing email costs the same time as a wrong
  // password — closing the user-enumeration timing oracle.
  private static readonly DUMMY_HASH =
    '$argon2id$v=19$m=65536,t=3,p=4$m7CLwZQhsa7GdCYmbVGVVA$X94BIEsijy4iUnrkzHLHbb9PQ806fJ+RIUABD2CobSc';

  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly tokens: TokenService,
    private readonly refresh: RefreshService,
    private readonly passwords: PasswordService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AuthService.name);
  }

  /** Staff email+password → access + refresh (carrier chosen by the controller). */
  async login(
    email: string,
    password: string,
    rememberMe = false,
  ): Promise<AuthTokensResponse> {
    const [user] = await this.db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.email, email), notDeleted(users)));
    // Always run a verify (real hash, or the dummy when the email is unknown) so
    // the response time can't be used to enumerate which staff emails exist.
    const passwordOk = await this.passwords.verify(
      user?.passwordHash ?? AuthService.DUMMY_HASH,
      password,
    );
    if (!user || !passwordOk) {
      // No PII: log the outcome and (only if known) the user id — never email.
      this.logger.warn(
        { action: 'STAFF_LOGIN', outcome: 'FAILURE' },
        'staff login failed',
      );
      throw new AuthError('INVALID_CREDENTIALS');
    }
    this.logger.info(
      { action: 'STAFF_LOGIN', outcome: 'SUCCESS', actorUserId: user.id },
      'staff login succeeded',
    );
    return {
      accessToken: this.tokens.signAccess({ sub: user.id, kind: 'USER' }),
      refreshToken: await this.refresh.issue('USER', user.id, rememberMe),
    };
  }

  /** Rotate a refresh token → new access + refresh for the same subject. */
  async rotate(
    presented: string,
  ): Promise<
    AuthTokensResponse & { kind: 'USER' | 'BUYER'; remember: boolean }
  > {
    const rotated = await this.refresh.rotate(presented);
    return {
      accessToken: this.tokens.signAccess({
        sub: rotated.subjectId,
        kind: rotated.subjectKind,
      }),
      refreshToken: rotated.token,
      kind: rotated.subjectKind,
      remember: rotated.remember,
    };
  }

  logout(presented: string): Promise<void> {
    return this.refresh.revoke(presented);
  }
}
