import type { PriorityTokenResponse } from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import type { Wire } from './wire';

export const PRIORITY_TOKENS_KEY = ['priority-tokens', 'mine'] as const;

function reviveToken(wire: Wire<PriorityTokenResponse>): PriorityTokenResponse {
  return { ...wire, expiresAt: new Date(wire.expiresAt) };
}

/** The buyer's live priority tokens (O13) — server hides consumed/expired. */
export function useMyPriorityTokens() {
  return useQuery({
    queryKey: PRIORITY_TOKENS_KEY,
    queryFn: async () => {
      const rows = await apiFetch<Wire<PriorityTokenResponse>[]>('/me/priority-tokens');
      return rows.map(reviveToken);
    },
  });
}

/** Aim a token at a venue: its next publish auto-reserves. */
export function useArmToken() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { tokenId: string; venueId: string }) =>
      apiFetch<Wire<PriorityTokenResponse>[]>(`/me/priority-tokens/${input.tokenId}/target`, {
        method: 'PUT',
        body: { venueId: input.venueId },
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: PRIORITY_TOKENS_KEY }),
  });
}

export function useDisarmToken() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) =>
      apiFetch<Wire<PriorityTokenResponse>[]>(`/me/priority-tokens/${tokenId}/target`, {
        method: 'DELETE',
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: PRIORITY_TOKENS_KEY }),
  });
}

/** First unaimed token — the one a "use priority" tap would spend. */
export function freeToken(list: PriorityTokenResponse[]): PriorityTokenResponse | null {
  return list.find((token) => token.target === null) ?? null;
}

/** The token armed at a given venue, if any (renders the armed state per row). */
export function tokenArmedAt(
  list: PriorityTokenResponse[],
  venueId: string,
): PriorityTokenResponse | null {
  return list.find((token) => token.target?.venueId === venueId) ?? null;
}

/** Soonest expiry across live tokens — the Profil subtitle. */
export function earliestTokenExpiry(list: PriorityTokenResponse[]): Date | null {
  let min: Date | null = null;
  for (const token of list) {
    if (min === null || token.expiresAt.getTime() < min.getTime()) {
      min = token.expiresAt;
    }
  }
  return min;
}
