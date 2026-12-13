import {
  loginRequestSchema,
  forgotPasswordRequestSchema,
  resetPasswordRequestSchema,
  type ChangePasswordRequest,
  type LoginRequest,
  type ForgotPasswordRequest,
  type ResetPasswordRequest,
  type StaffMeResponse,
  type VenueResponse,
} from '@so/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import i18n, { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../i18n';
import { apiFetch } from './api-client';
import { queryClient } from './query';

/** Active panel language → mail language for the reset flow (sr fallback). */
const currentLocale = (): Locale =>
  SUPPORTED_LOCALES.find((l) => l === i18n.language) ?? DEFAULT_LOCALE;

/** Query key for the staff venues list — doubles as the session probe. */
export const VENUES_KEY = ['venues'] as const;

/** JSON wire shape of a venue list item: trialEndsAt arrives as an ISO string. */
type VenueListItemWire = Omit<VenueResponse, 'trialEndsAt'> & {
  trialEndsAt: string | null;
};

/**
 * The staff's accessible venues. There is NO staff `/me` endpoint, so this
 * query IS the session probe: 200 ⇒ logged in (+ the venues), 401 ⇒ not.
 * trialEndsAt is revived to a Date at the edge (the „Probni period
 * do {datum}" pill compares it against `now`).
 */
export function useVenues() {
  return useQuery({
    queryKey: VENUES_KEY,
    queryFn: async (): Promise<VenueResponse[]> => {
      const wire = await apiFetch<VenueListItemWire[]>('/venues');
      return wire.map((venue) => ({
        ...venue,
        trialEndsAt: venue.trialEndsAt === null ? null : new Date(venue.trialEndsAt),
      }));
    },
  });
}

export const STAFF_ME_KEY = ['staff-me'] as const;

/**
 * Who am I (staff). The role decides which nav sections the shell OFFERS —
 * the API guards stay the source of truth.
 */
export function useStaffMe() {
  return useQuery({
    queryKey: STAFF_ME_KEY,
    queryFn: () => apiFetch<StaffMeResponse>('/users/me'),
  });
}

/**
 * Email+password login. The landing depends on the ROLE: an ADMIN has no
 * venues, so sending them to /venue would 403 the session probe and bounce
 * them straight back to /login — an invisible loop. Everyone else keeps the
 * venue shell.
 */
export function useLogin() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (input: LoginRequest) =>
      apiFetch<void>('/auth/login', {
        method: 'POST',
        body: loginRequestSchema.parse(input),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: VENUES_KEY });
      const me = await queryClient.fetchQuery({
        queryKey: STAFF_ME_KEY,
        queryFn: () => apiFetch<StaffMeResponse>('/users/me'),
      });
      navigate(me.role === 'ADMIN' ? '/admin' : '/venue', { replace: true });
    },
  });
}

/**
 * Logout — the API revokes the session and clears the httpOnly cookies. Cached
 * data is dropped and the user returns to login even if that request fails
 * (offline): the screen must not keep showing the previous user's data. The
 * cookies, which only the API can clear, then remain until they expire.
 */
export function useLogout() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => apiFetch<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.clear();
      navigate('/login', { replace: true });
    },
  });
}

/** Request a reset link. Always 204 (anti-enumeration); the UI shows a neutral note. */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (input: ForgotPasswordRequest) =>
      apiFetch<void>('/auth/forgot-password', {
        method: 'POST',
        body: forgotPasswordRequestSchema.parse({
          locale: currentLocale(),
          ...input,
        }),
      }),
  });
}

/** Redeem the mailed token + set a new password. */
export function useResetPassword() {
  return useMutation({
    mutationFn: (input: ResetPasswordRequest) =>
      apiFetch<void>('/auth/reset-password', {
        method: 'POST',
        body: resetPasswordRequestSchema.parse(input),
      }),
  });
}

/** Authenticated self-service: prove the current password, set a new one. */
export function useChangePassword() {
  return useMutation({
    mutationFn: (body: ChangePasswordRequest) =>
      apiFetch<void>('/auth/change-password', { method: 'POST', body }),
  });
}
