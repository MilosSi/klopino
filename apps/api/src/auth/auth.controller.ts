import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ZodSerializerDto } from 'nestjs-zod';
import type { Env } from '../config/env';
import { AuthService } from './auth.service';
import { BuyerAuthService } from './buyer-auth.service';
import {
  AuthTokensDto,
  BuyerForgotPasswordDto,
  BuyerLoginDto,
  BuyerRegisterDto,
  BuyerResendVerificationDto,
  BuyerResetPasswordDto,
  BuyerVerifyEmailDto,
  LoginDto,
  RefreshBodyDto,
} from './auth.dto';
import { AuthError } from './errors';
import { Public } from './public.decorator';

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

// All auth routes are token-free: register/login mint tokens; refresh/logout carry
// their own refresh credential (cookie/body), not an access token.
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly buyerAuth: BuyerAuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ---- buyer (bearer in body) — email + password ----

  @Post('buyer/register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ZodSerializerDto(AuthTokensDto)
  register(@Body() dto: BuyerRegisterDto) {
    return this.buyerAuth.register(dto);
  }

  @Post('buyer/login')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ZodSerializerDto(AuthTokensDto)
  buyerLogin(@Body() dto: BuyerLoginDto) {
    return this.buyerAuth.login(dto.email, dto.password);
  }

  @Post('buyer/verify-email')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyEmail(@Body() dto: BuyerVerifyEmailDto): Promise<void> {
    await this.buyerAuth.verifyEmail(dto.token);
  }

  @Post('buyer/resend-verification')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async resendVerification(
    @Body() dto: BuyerResendVerificationDto,
  ): Promise<void> {
    await this.buyerAuth.resendVerification(dto.email, dto.locale);
  }

  @Post('buyer/forgot-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async buyerForgotPassword(
    @Body() dto: BuyerForgotPasswordDto,
  ): Promise<void> {
    await this.buyerAuth.forgotPassword(dto.email, dto.locale);
  }

  @Post('buyer/reset-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async buyerResetPassword(@Body() dto: BuyerResetPasswordDto): Promise<void> {
    await this.buyerAuth.resetPassword(dto.token, dto.newPassword);
  }

  // ---- staff (httpOnly cookies) ----

  @Post('login')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const remember = dto.rememberMe ?? false;
    const tokens = await this.auth.login(dto.email, dto.password, remember);
    this.setCookies(res, tokens.accessToken, tokens.refreshToken, remember);
  }

  // ---- shared: rotate. Cookie carrier = staff; body carrier = buyer ----

  @Post('refresh')
  @ZodSerializerDto(AuthTokensDto)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: RefreshBodyDto,
  ) {
    const presented =
      (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE] ??
      body?.refreshToken;
    if (!presented) throw new AuthError('UNAUTHENTICATED');
    const rotated = await this.auth.rotate(presented);
    if (rotated.kind === 'USER') {
      this.setCookies(
        res,
        rotated.accessToken,
        rotated.refreshToken,
        rotated.remember,
      );
      return { accessToken: '', refreshToken: '' };
    }
    return {
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
    };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: RefreshBodyDto,
  ): Promise<void> {
    const presented =
      (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE] ??
      body?.refreshToken;
    if (presented) await this.auth.logout(presented);
    // Must match the attributes used when setting, or the browser keeps them.
    res.clearCookie(ACCESS_COOKIE, this.cookieBase());
    res.clearCookie(REFRESH_COOKIE, { ...this.cookieBase(), path: '/auth' });
  }

  private cookieBase() {
    return {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      sameSite: 'lax' as const,
      domain: this.config.get('COOKIE_DOMAIN', { infer: true }),
    };
  }

  private setCookies(
    res: Response,
    access: string,
    refresh: string,
    remember: boolean,
  ): void {
    const base = this.cookieBase();
    res.cookie(ACCESS_COOKIE, access, base);
    // Remembered sessions get a persistent refresh cookie aligned with the DB
    // row's TTL; otherwise it stays a browser-session cookie (dies on close —
    // the meaning of an unchecked „Zapamti me"). The access cookie is always
    // session-scoped: short-lived and recoverable via refresh. REFRESH_TTL_STAFF_DAYS
    // is safe here because this method is staff-only by construction — the
    // refresh branch calls it under `kind === 'USER'`; buyers get bearer
    // tokens in the response body and never reach setCookies.
    const ttlMs =
      this.config.get('REFRESH_TTL_STAFF_DAYS', { infer: true }) * 86_400_000;
    res.cookie(REFRESH_COOKIE, refresh, {
      ...base,
      path: '/auth',
      ...(remember ? { maxAge: ttlMs } : {}),
    });
  }
}
