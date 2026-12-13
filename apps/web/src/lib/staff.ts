import type { SelfProfileUpdateRequest, StaffListItem, StaffUpdateRequest } from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { STAFF_ME_KEY } from './auth';
import { uploadImageVia } from './upload-image';

/** Query key for the scoped staff list (Zaposleni). */
export const STAFF_LIST_KEY = ['staff-list'] as const;

/** The staff the actor may see — the API scopes by venue overlap, never the UI. */
export function useStaffList() {
  return useQuery({
    queryKey: STAFF_LIST_KEY,
    queryFn: () => apiFetch<StaffListItem[]>('/users'),
  });
}

/**
 * Update a staff account: name fix and/or replace assignments WITHIN the
 * actor's authority (partial semantics — foreign venues stay untouched,
 * decided server-side).
 */
export function useUpdateStaff(userId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StaffUpdateRequest) =>
      apiFetch<StaffListItem>(`/users/${userId}`, { method: 'PATCH', body }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: STAFF_LIST_KEY });
    },
  });
}

/** Offboard: remove the target's assignments in the actor's scope — the account survives. */
export function useOffboardStaff(userId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>(`/users/${userId}/venues`, { method: 'DELETE' }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: STAFF_LIST_KEY });
    },
  });
}

/**
 * Upload a profile photo for a staff account and return the storage key to
 * confirm via PATCH — the shared image pipeline (client downscale, presigned
 * POST) against the staff avatar endpoint.
 */
export async function uploadStaffAvatar(userId: string, file: File): Promise<string> {
  return uploadImageVia(`/users/${userId}/avatar-upload-url`, file);
}

/**
 * Update the logged-in user's own name and/or photo (`PATCH /users/me`) — no
 * id in the path, so there is no IDOR surface by construction. Refreshes the
 * who-am-I probe (sidebar/header read it) and the staff list (name/photo
 * shown there too).
 */
export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SelfProfileUpdateRequest) =>
      apiFetch<StaffListItem>('/users/me', { method: 'PATCH', body }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: STAFF_ME_KEY }),
        client.invalidateQueries({ queryKey: STAFF_LIST_KEY }),
      ]);
    },
  });
}

/** Upload the logged-in user's own profile photo — same pipeline, self target. */
export async function uploadMyAvatar(file: File): Promise<string> {
  return uploadImageVia('/users/me/avatar-upload-url', file);
}

/**
 * Remove the account from the chain (rotation): soft-delete — the email is
 * freed for the next employer the same instant, history stays.
 */
export function useDeleteStaff(userId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>(`/users/${userId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: STAFF_LIST_KEY });
    },
  });
}
