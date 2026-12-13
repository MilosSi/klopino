import type { BuyerNotification } from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import type { Wire } from './wire';

export const NOTIFICATIONS_KEY = ['notifications', 'mine'] as const;

function revive(wire: Wire<BuyerNotification>): BuyerNotification {
  return { ...wire, createdAt: new Date(wire.createdAt) };
}

/** The in-app inbox (also feeds the bell badge — any unseen row lights it). */
export function useMyNotifications() {
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: async () => {
      const rows = await apiFetch<Wire<BuyerNotification>[]>('/me/notifications');
      return rows.map(revive);
    },
    // The badge should notice fresh sends without an app restart.
    refetchInterval: 60_000,
  });
}

/** „Pročitao sam sve" — stamps the watermark, the badge goes quiet. */
export function useMarkNotificationsSeen() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>('/me/notifications/seen', { method: 'POST' }),
    onSuccess: () => void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

/** „Obriši sve" — empties the inbox (server keeps the dedup ledger). */
export function useClearNotifications() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>('/me/notifications/clear', { method: 'POST' }),
    onSuccess: () => void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}
