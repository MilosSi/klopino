import { LOCALES } from '@so/domain';
import { z } from 'zod';
import { accountEmailSchema } from './account-email';

/**
 * Buyer auth: email + password registration.
 * Request shapes are hand-written (they don't mirror a table row). Tokens are
 * returned via `authTokensResponseSchema` (see ./auth). A verification token and
 * a reset token are opaque high-entropy strings mailed to the buyer; only their
 * SHA-256 is ever stored (see buyer_auth_tokens).
 */

// Serbian mobile only in MVP: +3816 followed by a 7- or 8-digit subscriber
// number. Format-validated, never uniqueness-enforced while unverified.
const serbianMobile = z.string().regex(/^\+3816\d{7,8}$/, 'Invalid Serbian mobile number');

const buyerPassword = z.string().min(10).max(200);

// App language of the requesting client — picks the language of the resulting
// transactional mail (and is persisted at registration). Optional: absent on
// older clients ⇒ sr.
const mailLocale = z.enum(LOCALES).optional();

// confirmPassword is validated at the contract (shared FE/BE) so the API also
// rejects a mismatch — the server only ever stores `password`.
export const buyerRegisterRequestSchema = z
  .object({
    name: z.string().min(1).max(120),
    email: accountEmailSchema,
    password: buyerPassword,
    confirmPassword: z.string().min(1).max(200),
    phone: serbianMobile,
    locale: mailLocale,
  })
  .refine((req) => req.password === req.confirmPassword, {
    message: 'passwords do not match',
    path: ['confirmPassword'],
  });
export type BuyerRegisterRequest = z.infer<typeof buyerRegisterRequestSchema>;

export const buyerLoginRequestSchema = z.object({
  email: accountEmailSchema,
  password: z.string().min(1).max(200),
});
export type BuyerLoginRequest = z.infer<typeof buyerLoginRequestSchema>;

/** Redeem the mailed verification token → marks the email confirmed. */
export const buyerVerifyEmailRequestSchema = z.object({
  token: z.string().min(20).max(200),
});
export type BuyerVerifyEmailRequest = z.infer<typeof buyerVerifyEmailRequestSchema>;

/** Ask for a fresh verification link. Always answered 204 (anti-enumeration). */
export const buyerResendVerificationRequestSchema = z.object({
  email: accountEmailSchema,
  locale: mailLocale,
});
export type BuyerResendVerificationRequest = z.infer<typeof buyerResendVerificationRequestSchema>;

/** Buyer password recovery — mirrors the staff shapes, buyer-scoped. */
export const buyerForgotPasswordRequestSchema = z.object({
  email: accountEmailSchema,
  locale: mailLocale,
});
export type BuyerForgotPasswordRequest = z.infer<typeof buyerForgotPasswordRequestSchema>;

export const buyerResetPasswordRequestSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: buyerPassword,
});
export type BuyerResetPasswordRequest = z.infer<typeof buyerResetPasswordRequestSchema>;
