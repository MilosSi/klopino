import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './auth.dto';
import { PasswordResetService } from './password-reset.service';
import { CurrentUser, Roles, type StaffPrincipal } from './principal';
import { Public } from './public.decorator';

const REFRESH_COOKIE = 'refresh_token';

/**
 * Account recovery. Pure transport: each method validates a DTO, calls one
 * service method, and maps to a status — no business logic here. NOT @Public at
 * the class level (unlike AuthController): forgot/reset opt out per-route, but
 * change-password stays behind the global JwtAuthGuard.
 */
@Controller('auth')
export class PasswordController {
  constructor(private readonly passwordReset: PasswordResetService) {}

  /** Always 204 — never reveals whether the email exists (anti-enumeration). */
  @Public()
  @Post('forgot-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgot(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.passwordReset.forgot(dto.email, dto.locale);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async reset(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.passwordReset.reset(dto.token, dto.newPassword);
  }

  /**
   * Staff only (buyers change passwords through their own flow). The principal
   * comes from the session, never the body; throttled like login because it
   * verifies the current password.
   */
  @Post('change-password')
  @HttpCode(204)
  @Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async change(
    @CurrentUser() user: StaffPrincipal,
    @Req() req: Request,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    const presentedRefresh = (
      req.cookies as Record<string, string> | undefined
    )?.[REFRESH_COOKIE];
    await this.passwordReset.changePassword(
      user.userId,
      dto.currentPassword,
      dto.newPassword,
      presentedRefresh,
    );
  }
}
