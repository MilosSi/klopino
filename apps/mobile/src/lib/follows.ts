import type { VenueFollowResponse } from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';

export const FOLLOWS_KEY = ['follows', 'mine'] as const;

/** The „Pratiš" list — also answers "am I following venue X?" for the detail. */
export function useMyFollows() {
  return useQuery({
    queryKey: FOLLOWS_KEY,
    queryFn: () => apiFetch<VenueFollowResponse[]>('/me/follows'),
  });
}

export function useFollowVenue() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (venueId: string) => apiFetch<void>(`/me/follows/${venueId}`, { method: 'PUT' }),
    onSuccess: () => void client.invalidateQueries({ queryKey: FOLLOWS_KEY }),
  });
}

export function useUnfollowVenue() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (venueId: string) => apiFetch<void>(`/me/follows/${venueId}`, { method: 'DELETE' }),
    onSuccess: () => void client.invalidateQueries({ queryKey: FOLLOWS_KEY }),
  });
}
