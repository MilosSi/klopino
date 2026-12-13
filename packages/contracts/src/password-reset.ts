import { LOCALES } from '@so/domain';
import { z } from 'zod';
import { accountEmailSchema } from './account-email';

/**
 * Account recovery request shapes for staff/admin email+password accounts.
 * The reset token is an opaque high-entropy string mailed to the user; only its
 * SHA-256 is ever stored server-side (see password_reset_tokens). A new password
 * is min 10 chars (stronger than login, which accepts any existing credential).
 */

/** Step 1: ask for a reset link by email. Always answered 204 (anti-enumeration).
 *  `locale` = the panel's active language → language of the reset mail (sr default). */
export const forgotPasswordRequestSchema = z.object({
  email: accountEmailSchema,
  locale: z.enum(LOCALES).optional(),
});
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;

/** Step 2: redeem the mailed token + set a new password. */
export const resetPasswordRequestSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: z.string().min(10).max(200),
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

/** Authenticated self-service change: prove the current password, set a new one. */
export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(10).max(200),
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;
