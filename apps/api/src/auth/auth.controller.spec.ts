import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { Env } from '../config/env';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';
import type { BuyerAuthService } from './buyer-auth.service';

// A cookie is only removed when the clearing Set-Cookie carries the same
// Domain and Path it was set with; otherwise the browser keeps the original.
describe('AuthController cookies', () => {
  function controllerWith(domain: string | undefined) {
    const values: Partial<Record<keyof Env, unknown>> = {
      COOKIE_SECURE: true,
      COOKIE_DOMAIN: domain,
      REFRESH_TTL_STAFF_DAYS: 7,
    };
    const config = {
      get: (key: keyof Env) => values[key],
    } as unknown as ConfigService<Env, true>;
    const auth = {
      login: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r' }),
      logout: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuthService;
    return new AuthController(auth, {} as BuyerAuthService, config);
  }

  function fakeResponse() {
    const set: Array<[string, Record<string, unknown>]> = [];
    const cleared: Array<[string, Record<string, unknown>]> = [];
    const res = {
      cookie: (
        name: string,
        _value: string,
        options: Record<string, unknown>,
      ) => set.push([name, options]),
      clearCookie: (name: string, options: Record<string, unknown> = {}) =>
        cleared.push([name, options]),
    } as unknown as Response;
    return { res, set, cleared };
  }

  it('clears both cookies with the same domain, path and flags they were set with', async () => {
    const controller = controllerWith('example.com');
    const login = fakeResponse();
    await controller.login(
      { email: 'a@example.com', password: 'x', rememberMe: true },
      login.res,
    );
    const logout = fakeResponse();
    await controller.logout(
      { cookies: { refresh_token: 'r' } } as unknown as Request,
      logout.res,
      {},
    );

    // Express treats a missing path as '/'.
    const attrs = (o: Record<string, unknown> | undefined) => ({
      domain: o?.domain,
      path: o?.path ?? '/',
      secure: o?.secure,
      sameSite: o?.sameSite,
    });
    for (const [name, options] of login.set) {
      const clear = logout.cleared.find(([n]) => n === name)?.[1];
      expect(attrs(clear)).toEqual(attrs(options));
    }
    expect(logout.cleared.map(([n]) => n).sort()).toEqual([
      'access_token',
      'refresh_token',
    ]);
  });
});
