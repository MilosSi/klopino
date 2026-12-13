import type {
  AdminStaffCreateRequest,
  AdminStaffItem,
  AdminStaffListResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { ADMIN_LIST_PAGE_SIZE, type Wire } from './admin-shared';

// ---- Zaposleni (server-side filters) ----

/** Minimum useful `q` — shorter (but non-empty) queries never leave the client. */
export const STAFF_SEARCH_MIN = 3;

export interface AdminStaffListParams {
  q: string;
  /** Invite-state filter (server-side); null = both. */
  invite: 'active' | 'pending' | null;
  sort: 'name' | 'createdAt';
  desc: boolean;
  page: number;
}

type AdminStaffListResponseWire = Omit<AdminStaffListResponse, 'items'> & {
  items: Wire<AdminStaffItem>[];
};

function staffListPath(params: AdminStaffListParams): string {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.invite) search.set('invite', params.invite);
  search.set('sort', params.sort);
  search.set('desc', String(params.desc));
  search.set('page', String(params.page));
  search.set('pageSize', String(ADMIN_LIST_PAGE_SIZE));
  return `/admin/staff?${search.toString()}`;
}

/** One server-side page of the Zaposleni table plus the pill inviteCounts. */
export function useAdminStaffList(params: AdminStaffListParams) {
  return useQuery({
    // The 'staff' prefix keeps the mutation invalidations below matching.
    queryKey: ['admin', 'staff', 'list', params] as const,
    queryFn: async (): Promise<AdminStaffListResponse> => {
      const wire = await apiFetch<AdminStaffListResponseWire>(staffListPath(params));
      return {
        ...wire,
        items: wire.items.map((item) => ({ ...item, createdAt: new Date(item.createdAt) })),
      };
    },
  });
}

/** POST /admin/staff — invite-mint a new ADMIN. Settling refetches the table. */
export function useInviteAdminStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AdminStaffCreateRequest) =>
      apiFetch<Wire<AdminStaffItem>>('/admin/staff', { method: 'POST', body }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'staff'] });
    },
  });
}

/** Re-mail the set-password invite of a still-pending admin (409 once active). */
export function useResendStaffInvite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string }) =>
      apiFetch<undefined>(`/admin/staff/${id}/resend-invite`, { method: 'POST', body: {} }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'staff'] });
    },
  });
}

/** Offboard (soft delete) a fellow admin — the API 409s a self-offboard. */
export function useOffboardStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string }) =>
      apiFetch<undefined>(`/admin/staff/${id}`, { method: 'DELETE' }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'staff'] });
    },
  });
}
