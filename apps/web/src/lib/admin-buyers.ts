import type {
  AdminBuyerDetail,
  AdminBuyerListItem,
  AdminBuyerListResponse,
  BuyerBanRequest,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { ADMIN_LIST_PAGE_SIZE, type Wire } from './admin-shared';

// ---- Kupci (browsable table) ----

/** Minimum useful `q` — shorter (but non-empty) queries never leave the client. */
export const BUYER_SEARCH_MIN = 3;

export type AdminBuyerStatusFilter = AdminBuyerListItem['effectiveStatus'];

export interface AdminBuyerListParams {
  q: string;
  /** EFFECTIVE-status filter (server-side); null = both. */
  status: AdminBuyerStatusFilter | null;
  sort: 'memberSince' | 'savedMeals' | 'name';
  desc: boolean;
  page: number;
}

type AdminBuyerListResponseWire = Omit<AdminBuyerListResponse, 'items'> & {
  items: Wire<AdminBuyerListItem>[];
};

function buyerListPath(params: AdminBuyerListParams): string {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.status) search.set('status', params.status);
  search.set('sort', params.sort);
  search.set('desc', String(params.desc));
  search.set('page', String(params.page));
  search.set('pageSize', String(ADMIN_LIST_PAGE_SIZE));
  return `/admin/buyers?${search.toString()}`;
}

function parseBuyerListWire(wire: AdminBuyerListResponseWire): AdminBuyerListResponse {
  return {
    ...wire,
    items: wire.items.map((item) => ({
      ...item,
      banExpiresAt: item.banExpiresAt === null ? null : new Date(item.banExpiresAt),
      memberSince: new Date(item.memberSince),
    })),
  };
}

/** One server-side page of the Kupci table plus the filter-pill statusCounts. */
export function useAdminBuyerList(params: AdminBuyerListParams) {
  return useQuery({
    queryKey: ['admin', 'buyers', 'list', params] as const,
    queryFn: async () =>
      parseBuyerListWire(await apiFetch<AdminBuyerListResponseWire>(buyerListPath(params))),
  });
}

type AdminBuyerDetailWire = Wire<
  Omit<
    AdminBuyerDetail,
    'banContext' | 'strikes' | 'activeReservations' | 'lastRatings' | 'priorityTokens'
  >
> & {
  banContext: Wire<NonNullable<AdminBuyerDetail['banContext']>> | null;
  strikes: Wire<AdminBuyerDetail['strikes'][number]>[];
  activeReservations: Wire<AdminBuyerDetail['activeReservations'][number]>[];
  lastRatings: Wire<AdminBuyerDetail['lastRatings'][number]>[];
  priorityTokens: Wire<AdminBuyerDetail['priorityTokens'][number]>[];
};

function parseBuyerDetailWire(wire: AdminBuyerDetailWire): AdminBuyerDetail {
  return {
    ...wire,
    banExpiresAt: wire.banExpiresAt === null ? null : new Date(wire.banExpiresAt),
    memberSince: new Date(wire.memberSince),
    banContext:
      wire.banContext === null ? null : { ...wire.banContext, at: new Date(wire.banContext.at) },
    strikes: wire.strikes.map((strike) => ({
      ...strike,
      at: new Date(strike.at),
      expiresAt: new Date(strike.expiresAt),
    })),
    activeReservations: wire.activeReservations.map((reservation) => ({
      ...reservation,
      windowStartUtc: new Date(reservation.windowStartUtc),
      windowEndUtc: new Date(reservation.windowEndUtc),
    })),
    lastRatings: wire.lastRatings.map((rating) => ({ ...rating, date: new Date(rating.date) })),
    priorityTokens: wire.priorityTokens.map((token) => ({
      ...token,
      expiresAt: new Date(token.expiresAt),
    })),
  };
}

/** The full buyer card (v2 detail — strikes, ban context, reservations, ratings). */
export function useAdminBuyerDetail(id: string) {
  return useQuery({
    queryKey: ['admin', 'buyers', 'detail', id] as const,
    queryFn: async () =>
      parseBuyerDetailWire(await apiFetch<AdminBuyerDetailWire>(`/admin/buyers/${id}`)),
    enabled: id.length > 0,
  });
}

/**
 * Remove one strike. Settling — success OR error — invalidates every buyer
 * query: a 404 on repeat means the strike is already removed, so the refetch
 * is exactly what reconciles the card (spec: treat as already-removed).
 */
export function useRemoveBuyerStrike(buyerId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ strikeId }: { strikeId: string }) =>
      apiFetch<AdminBuyerDetailWire>(`/admin/buyers/${buyerId}/strikes/${strikeId}`, {
        method: 'DELETE',
      }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'buyers'] });
    },
  });
}

/** Ban (pause) a buyer: `days` 30/90, absent = permanent. Settle refetches. */
export function useBanBuyer(buyerId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BuyerBanRequest) =>
      apiFetch<AdminBuyerDetailWire>(`/admin/buyers/${buyerId}/ban`, { method: 'POST', body }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'buyers'] });
    },
  });
}

/** Lift a ban. Settle refetches the card (and any cached search rows). */
export function useUnbanBuyer(buyerId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<AdminBuyerDetailWire>(`/admin/buyers/${buyerId}/ban`, { method: 'DELETE' }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'buyers'] });
    },
  });
}
