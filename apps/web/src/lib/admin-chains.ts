import type {
  AdminChainUpdateRequest,
  AdminChainDetail,
  AdminChainListResponse,
  AdminChainLogoResponse,
  AdminVenueListItem,
  AdminVenueListResponse,
  ChainCreateRequest,
  ChainPricing,
  ChainPricingUpdateRequest,
  ChainResponse,
  ChainTrialUpdateRequest,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { ADMIN_LIST_PAGE_SIZE, type Wire } from './admin-shared';
import { uploadImageVia } from './upload-image';

// ---- Lokali i lanci ----

export type AdminVenueStatus = AdminVenueListItem['status'];

export interface AdminVenueListParams {
  q: string;
  status: AdminVenueStatus | null;
  chainId: string | null;
  sort: 'name' | 'createdAt' | 'status';
  desc: boolean;
  page: number;
}

type AdminVenueListResponseWire = Omit<AdminVenueListResponse, 'items'> & {
  items: Wire<AdminVenueListItem>[];
};

function venueListPath(params: AdminVenueListParams): string {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.status) search.set('status', params.status);
  if (params.chainId) search.set('chainId', params.chainId);
  search.set('sort', params.sort);
  search.set('desc', String(params.desc));
  search.set('page', String(params.page));
  search.set('pageSize', String(ADMIN_LIST_PAGE_SIZE));
  return `/admin/venues?${search.toString()}`;
}

/** One server-side page of the Lokali table plus the filter-pill statusCounts. */
export function useAdminVenueList(params: AdminVenueListParams) {
  return useQuery({
    queryKey: ['admin', 'venues', params] as const,
    queryFn: async (): Promise<AdminVenueListResponse> => {
      const wire = await apiFetch<AdminVenueListResponseWire>(venueListPath(params));
      return {
        ...wire,
        items: wire.items.map((item) => ({
          ...item,
          createdAt: new Date(item.createdAt),
          trialEndsAt: item.trialEndsAt === null ? null : new Date(item.trialEndsAt),
        })),
      };
    },
  });
}

export interface AdminChainListParams {
  q: string;
  sort: 'name' | 'noShowRate';
  page: number;
}

function chainListPath(params: AdminChainListParams, pageSize: number): string {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  search.set('sort', params.sort);
  search.set('page', String(params.page));
  search.set('pageSize', String(pageSize));
  return `/admin/chains?${search.toString()}`;
}

/** One server-side page of the Lanci table (no Date fields on the wire). */
export function useAdminChainList(params: AdminChainListParams) {
  return useQuery({
    queryKey: ['admin', 'chains', 'list', params] as const,
    queryFn: () => apiFetch<AdminChainListResponse>(chainListPath(params, ADMIN_LIST_PAGE_SIZE)),
  });
}

/**
 * The chains behind the „Svi lanci" dropdown — one max-size page (50, the
 * contract cap) is plenty for the pilot network and keeps the control simple.
 */
export function useAdminChainOptions() {
  return useQuery({
    queryKey: ['admin', 'chains', 'options'] as const,
    queryFn: () =>
      apiFetch<AdminChainListResponse>(chainListPath({ q: '', sort: 'name', page: 1 }, 50)),
  });
}

type AdminChainDetailWire = Omit<AdminChainDetail, 'chain' | 'owner' | 'venues' | 'trial'> & {
  chain: Wire<AdminChainDetail['chain']>;
  owner: Wire<NonNullable<AdminChainDetail['owner']>> | null;
  venues: Wire<AdminChainDetail['venues'][number]>[];
  trial: Wire<AdminChainDetail['trial']>;
};

function parseChainDetailWire(wire: AdminChainDetailWire): AdminChainDetail {
  return {
    ...wire,
    chain: { ...wire.chain, createdAt: new Date(wire.chain.createdAt) },
    owner:
      wire.owner === null
        ? null
        : {
            ...wire.owner,
            passwordSetAt:
              wire.owner.passwordSetAt === null ? null : new Date(wire.owner.passwordSetAt),
          },
    venues: wire.venues.map((venue) => ({ ...venue, createdAt: new Date(venue.createdAt) })),
    trial: {
      ...wire.trial,
      trialUntil: wire.trial.trialUntil === null ? null : new Date(wire.trial.trialUntil),
    },
  };
}

/** The full admin chain workspace (KPI, red flag, pricing, owner, venues). */
export function useAdminChainDetail(id: string) {
  return useQuery({
    queryKey: ['admin', 'chains', 'detail', id] as const,
    queryFn: async () =>
      parseChainDetailWire(await apiFetch<AdminChainDetailWire>(`/admin/chains/${id}`)),
    enabled: id.length > 0,
  });
}

export type VenueLifecycleAction = 'suspend' | 'reactivate' | 'terminate';

/**
 * Venue lifecycle (suspend / reactivate / terminate). Settling — success OR
 * 409 conflict — invalidates the venue lists, every chain view (the venue may
 * sit inside a chain detail) and the anti-fraud metrics.
 */
export function useVenueLifecycle() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      venueId,
      action,
      reason,
    }: {
      venueId: string;
      action: VenueLifecycleAction;
      reason?: string;
    }) =>
      apiFetch<undefined>(`/admin/venues/${venueId}/${action}`, {
        method: 'PATCH',
        body: reason === undefined ? {} : { reason },
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'venues'] }),
        client.invalidateQueries({ queryKey: ['admin', 'chains'] }),
        client.invalidateQueries({ queryKey: ['admin', 'metrics'] }),
      ]);
    },
  });
}

/** POST /admin/chains response — the created chain (owner deliberately unused here). */
interface ChainCreateResponseWire {
  chain: Wire<ChainResponse>;
}

/** Create a chain + its first invited CHAIN_OWNER (no password — invite). */
export function useCreateChain() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ChainCreateRequest) =>
      apiFetch<ChainCreateResponseWire>('/admin/chains', { method: 'POST', body }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'chains'] }),
        client.invalidateQueries({ queryKey: ['admin', 'venues'] }),
      ]);
    },
  });
}

/**
 * PATCH /admin/chains/:id — full-object edit of the chain's
 * identity + contact fields. Settling invalidates every chain view so the
 * detail refetches the freshly saved values.
 */
export function useUpdateChain(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AdminChainUpdateRequest) =>
      apiFetch<AdminChainDetailWire>(`/admin/chains/${chainId}`, { method: 'PATCH', body }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'chains'] });
    },
  });
}

/** PATCH next-period pricing; the detail refetch renders the pending note. */
export function useUpdateChainPricing(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ChainPricingUpdateRequest) =>
      apiFetch<ChainPricing>(`/admin/chains/${chainId}/pricing`, { method: 'PATCH', body }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'chains'] });
    },
  });
}

/**
 * PATCH /admin/chains/:id/trial — the chain's trial config. Settling
 * invalidates the chain views (the read-only card line) AND the venue lists:
 * `applyToExistingVenues` bulk-changes venue rows' trialEndsAt.
 */
export function useUpdateChainTrial(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ChainTrialUpdateRequest) =>
      apiFetch<AdminChainDetailWire>(`/admin/chains/${chainId}/trial`, { method: 'PATCH', body }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'chains'] }),
        client.invalidateQueries({ queryKey: ['admin', 'venues'] }),
      ]);
    },
  });
}

/**
 * PATCH /admin/venues/:id/trial — manual per-venue trial end;
 * null clears it. Settling refetches the venue lists and the chain views.
 */
export function useAdjustVenueTrial() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ venueId, trialEndsAt }: { venueId: string; trialEndsAt: Date | null }) =>
      apiFetch<undefined>(`/admin/venues/${venueId}/trial`, {
        method: 'PATCH',
        body: { trialEndsAt },
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'venues'] }),
        client.invalidateQueries({ queryKey: ['admin', 'chains'] }),
      ]);
    },
  });
}

/** Chain-wide raskid — terminates the chain and every venue in it. */
export function useTerminateChain(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ reason }: { reason: string }) =>
      apiFetch<undefined>(`/admin/chains/${chainId}/terminate`, {
        method: 'PATCH',
        body: { reason },
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'chains'] }),
        client.invalidateQueries({ queryKey: ['admin', 'venues'] }),
        client.invalidateQueries({ queryKey: ['admin', 'metrics'] }),
      ]);
    },
  });
}

/**
 * File-input pre-filter mirroring CHAIN_LOGO_CONSTRAINTS.allowedContentTypes
 * (API-side, not importable into the web app) — the server stays the validator.
 */
export const CHAIN_LOGO_ACCEPT = 'image/png,image/jpeg,image/webp';

/** Chain logo through the shared image pipeline (admin presign target). */
export function uploadAdminChainLogo(chainId: string, file: File): Promise<string> {
  return uploadImageVia(`/admin/chains/${chainId}/logo-upload`, file);
}

/** PATCH the verified storage key (or null to clear) onto the chain. */
export function setAdminChainLogo(
  chainId: string,
  logoKey: string | null,
): Promise<AdminChainLogoResponse> {
  return apiFetch<AdminChainLogoResponse>(`/admin/chains/${chainId}/logo`, {
    method: 'PATCH',
    body: { logoKey },
  });
}

/**
 * Set or clear the chain logo from the detail: a picked file first rides the
 * shared upload pipeline, then the verified key (null = „Ukloni logo") is
 * PATCHed. Settling refetches every chain view, the detail included.
 */
export function useUpdateChainLogo(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ file }: { file: File | null }) => {
      const logoKey = file === null ? null : await uploadAdminChainLogo(chainId, file);
      return setAdminChainLogo(chainId, logoKey);
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'chains'] });
    },
  });
}

export type ChainOwnerMailKind = 'resend-invite' | 'send-password-reset';

/** Owner-card mail actions: reissue the invite, or send a normal reset. */
export function useChainOwnerMail(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind }: { kind: ChainOwnerMailKind }) =>
      apiFetch<undefined>(`/admin/chains/${chainId}/${kind}`, { method: 'POST', body: {} }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'chains'] });
    },
  });
}
