import {
  authTokensResponseSchema,
  buyerForgotPasswordRequestSchema,
  buyerLoginRequestSchema,
  buyerRegisterRequestSchema,
  buyerResendVerificationRequestSchema,
  buyerResetPasswordRequestSchema,
  buyerVerifyEmailRequestSchema,
  changePasswordRequestSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  resetPasswordRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class LoginDto extends createZodDto(loginRequestSchema) {}
export class AuthTokensDto extends createZodDto(authTokensResponseSchema) {}

// Buyer auth: email + password.
export class BuyerRegisterDto extends createZodDto(
  buyerRegisterRequestSchema,
) {}
export class BuyerLoginDto extends createZodDto(buyerLoginRequestSchema) {}
export class BuyerVerifyEmailDto extends createZodDto(
  buyerVerifyEmailRequestSchema,
) {}
export class BuyerResendVerificationDto extends createZodDto(
  buyerResendVerificationRequestSchema,
) {}
export class BuyerForgotPasswordDto extends createZodDto(
  buyerForgotPasswordRequestSchema,
) {}
export class BuyerResetPasswordDto extends createZodDto(
  buyerResetPasswordRequestSchema,
) {}

export class ForgotPasswordDto extends createZodDto(
  forgotPasswordRequestSchema,
) {}
export class ResetPasswordDto extends createZodDto(
  resetPasswordRequestSchema,
) {}
export class ChangePasswordDto extends createZodDto(
  changePasswordRequestSchema,
) {}

/** Optional body for refresh/logout — staff use the cookie, buyers send the token in body. */
export class RefreshBodyDto extends createZodDto(
  z.object({ refreshToken: z.string().optional() }),
) {}
