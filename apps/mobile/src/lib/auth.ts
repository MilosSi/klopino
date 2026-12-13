import {
  buyerForgotPasswordRequestSchema,
  buyerLoginRequestSchema,
  buyerRegisterRequestSchema,
  buyerResendVerificationRequestSchema,
  buyerVerifyEmailRequestSchema,
  type AuthTokensResponse,
  type BuyerForgotPasswordRequest,
  type BuyerLoginRequest,
  type BuyerRegisterRequest,
  type BuyerResendVerificationRequest,
  type BuyerVerifyEmailRequest,
  type MeResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import i18n, { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../i18n';
import { apiFetch, logout, setSession } from './api-client';
import { unregisterPush } from './push';

/** Active app language → mail language for auth flows (sr fallback). */
const currentLocale = (): Locale =>
  SUPPORTED_LOCALES.find((l) => l === i18n.language) ?? DEFAULT_LOCALE;

/** The signed-in buyer's own profile (name/email/phone + verification state). */
export const ME_KEY = ['me'] as const;
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: () => apiFetch<MeResponse>('/me'),
  });
}

/** Register → auto-login: the API returns bearer tokens; we store them. */
export function useRegister() {
  return useMutation({
    mutationFn: (input: BuyerRegisterRequest) =>
      apiFetch<AuthTokensResponse>('/auth/buyer/register', {
        method: 'POST',
        body: buyerRegisterRequestSchema.parse({
          locale: currentLocale(),
          ...input,
        }),
      }),
    onSuccess: (tokens) => setSession(tokens),
  });
}

/** Email + password → bearer tokens. */
export function useLogin() {
  return useMutation({
    mutationFn: (input: BuyerLoginRequest) =>
      apiFetch<AuthTokensResponse>('/auth/buyer/login', {
        method: 'POST',
        body: buyerLoginRequestSchema.parse(input),
      }),
    onSuccess: (tokens) => setSession(tokens),
  });
}

/** Redeem the emailed verification token (e.g. from a deep link). */
export function useVerifyEmail() {
  return useMutation({
    mutationFn: (input: BuyerVerifyEmailRequest) =>
      apiFetch<void>('/auth/buyer/verify-email', {
        method: 'POST',
        body: buyerVerifyEmailRequestSchema.parse(input),
      }),
  });
}

/** Resend the verification link. Always succeeds (anti-enumeration). */
export function useResendVerification() {
  return useMutation({
    mutationFn: (input: BuyerResendVerificationRequest) =>
      apiFetch<void>('/auth/buyer/resend-verification', {
        method: 'POST',
        body: buyerResendVerificationRequestSchema.parse({
          locale: currentLocale(),
          ...input,
        }),
      }),
  });
}

/** Request a password-reset link. Always 204 (anti-enumeration). */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (input: BuyerForgotPasswordRequest) =>
      apiFetch<void>('/auth/buyer/forgot-password', {
        method: 'POST',
        body: buyerForgotPasswordRequestSchema.parse({
          locale: currentLocale(),
          ...input,
        }),
      }),
  });
}

/**
 * Log out: unregister push first (it needs the session), revoke and forget the
 * refresh token, then drop every cached query so nothing of this buyer is
 * rendered for the next account on the same device.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await unregisterPush();
      await logout();
      queryClient.clear();
    },
  });
}
