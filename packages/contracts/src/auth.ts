import { buyers } from '@so/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { accountEmailSchema } from './account-email';

export const loginRequestSchema = z.object({
  email: accountEmailSchema,
  password: z.string().min(1).max(200),
  // „Zapamti me": persistent refresh cookie. Optional — omitted (older
  // clients, tests) means false = browser-session cookie.
  rememberMe: z.boolean().optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** Bearer tokens returned to the buyer (PWA/mobile). Staff get cookies instead. */
export const authTokensResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
});
export type AuthTokensResponse = z.infer<typeof authTokensResponseSchema>;

/**
 * Buyer self view — own profile + status + active strike count. Whitelisted
 * fields only: a buyer sees THEIR OWN name/email/phone (their data, no leak), plus
 * verification state so the app can prompt "confirm your email". `emailVerifiedAt`
 * is surfaced as a boolean `emailVerified` — the timestamp itself is not needed.
 */
export const meResponseSchema = createSelectSchema(buyers, {
  // drizzle-zod mistypes some columns (integer/text) as Buffer in this version —
  // override the ones we expose explicitly.
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  savedMealsCount: z.number().int().nonnegative(),
})
  .pick({
    id: true,
    name: true,
    email: true,
    phone: true,
    status: true,
    banExpiresAt: true,
    savedMealsCount: true,
  })
  .extend({
    emailVerified: z.boolean(),
    activeStrikeCount: z.number().int().nonnegative(),
    // The ban threshold (domain BAN_THRESHOLD) as DATA — the profile's strike
    // dots render from this; the client never hardcodes the rule.
    strikeLimit: z.number().int().positive(),
  });
export type MeResponse = z.infer<typeof meResponseSchema>;
