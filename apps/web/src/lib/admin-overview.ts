import type {
  AdminDisputeDetail,
  AdminDisputeResponse,
  AdminMetricsResponse,
  DisputeOverrideRequest,
  DisputeQueueItem,
  DisputeQueueResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { type Wire } from './admin-shared';

/** Server-side page size for the Sporovi table. */
export const DISPUTE_PAGE_SIZE = 12;

export type DisputeFilter = 'open' | 'all';

/** Pregled — the anti-fraud numbers (ADMIN only; the guard 403s the rest). */
export function useAdminMetrics() {
  return useQuery({
    queryKey: ['admin', 'metrics'] as const,
    queryFn: () => apiFetch<AdminMetricsResponse>('/admin/metrics'),
  });
}

type DisputeQueueItemWire = Wire<DisputeQueueItem>;
type DisputeQueueResponseWire = Omit<DisputeQueueResponse, 'items'> & {
  items: DisputeQueueItemWire[];
};
type AdminDisputeDetailWire = Wire<Omit<AdminDisputeDetail, 'buyer' | 'suf' | 'override'>> & {
  buyer: Wire<AdminDisputeDetail['buyer']>;
  suf: Wire<AdminDisputeDetail['suf']>;
  override: Wire<NonNullable<AdminDisputeDetail['override']>> | null;
};

function parseQueueItemWire(wire: DisputeQueueItemWire): DisputeQueueItem {
  return {
    ...wire,
    windowStartUtc: new Date(wire.windowStartUtc),
    windowEndUtc: new Date(wire.windowEndUtc),
    decisionDeadlineUtc:
      wire.decisionDeadlineUtc === null ? null : new Date(wire.decisionDeadlineUtc),
    openedAt: new Date(wire.openedAt),
  };
}

function parseQueueWire(wire: DisputeQueueResponseWire): DisputeQueueResponse {
  return { ...wire, items: wire.items.map(parseQueueItemWire) };
}

function parseDetailWire(wire: AdminDisputeDetailWire): AdminDisputeDetail {
  return {
    ...wire,
    openedAt: new Date(wire.openedAt),
    resolvedAt: wire.resolvedAt === null ? null : new Date(wire.resolvedAt),
    decisionDeadlineUtc:
      wire.decisionDeadlineUtc === null ? null : new Date(wire.decisionDeadlineUtc),
    override:
      wire.override === null
        ? null
        : { ...wire.override, overriddenAt: new Date(wire.override.overriddenAt) },
    buyer: { ...wire.buyer, memberSince: new Date(wire.buyer.memberSince) },
    suf: {
      ...wire.suf,
      windowStartUtc: new Date(wire.suf.windowStartUtc),
      windowEndUtc: new Date(wire.suf.windowEndUtc),
    },
  };
}

/**
 * One server-side page of the Sporovi queue (open-first, oldest-first) plus
 * the envelope counts that drive the filter pills and the page subtitle.
 */
export function useAdminDisputeQueue({ filter, page }: { filter: DisputeFilter; page: number }) {
  return useQuery({
    queryKey: ['admin', 'disputes', filter, page] as const,
    queryFn: async () =>
      parseQueueWire(
        await apiFetch<DisputeQueueResponseWire>(
          `/admin/disputes?filter=${filter}&page=${page}&pageSize=${DISPUTE_PAGE_SIZE}`,
        ),
      ),
  });
}

/**
 * The cheapest envelope read (`pageSize=1`): `openCount` feeds every badge and
 * `items[0]` is the oldest open dispute — the „Otvori najstariji spor" target.
 */
export function useAdminDisputeBadge() {
  return useQuery({
    queryKey: ['admin', 'disputes', 'badge'] as const,
    queryFn: async () =>
      parseQueueWire(
        await apiFetch<DisputeQueueResponseWire>('/admin/disputes?filter=open&pageSize=1'),
      ),
  });
}

/** One dispute with everything the resolution decision needs. */
export function useAdminDisputeDetail(id: string) {
  return useQuery({
    queryKey: ['admin', 'disputes', 'detail', id] as const,
    queryFn: async () =>
      parseDetailWire(await apiFetch<AdminDisputeDetailWire>(`/admin/disputes/${id}`)),
    enabled: id.length > 0,
  });
}

/**
 * Admin resolution. Settling (success OR 409 conflict) invalidates every
 * dispute query — list pages, the badge, the detail — plus the anti-fraud
 * metrics, so a stale queue can never linger after a decision.
 */
export function useResolveDispute(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ decision }: { decision: 'buyer' | 'venue' }) =>
      apiFetch<Wire<AdminDisputeResponse>>(`/admin/disputes/${id}/resolve-${decision}`, {
        method: 'PATCH',
        body: {},
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'disputes'] }),
        client.invalidateQueries({ queryKey: ['admin', 'metrics'] }),
      ]);
    },
  });
}

/**
 * Decision override / storno: PATCH the derived flip direction
 * with a mandatory reason. The response is the slim resolve envelope, so the
 * settle-time invalidation below (same prefix set as `useResolveDispute` —
 * success OR 409) is what refetches the detail and renders the override block.
 */
export function useOverrideDispute(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ to, reason }: DisputeOverrideRequest) =>
      apiFetch<Wire<AdminDisputeResponse>>(`/admin/disputes/${id}/override`, {
        method: 'PATCH',
        body: { to, reason },
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'disputes'] }),
        client.invalidateQueries({ queryKey: ['admin', 'metrics'] }),
      ]);
    },
  });
}
