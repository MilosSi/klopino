import type { VenueDetailResponse, VenueProfileUpdateRequest } from '@so/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { VENUES_KEY } from './auth';
import { ponudaKeys } from './offer-templates';

/** Owner edit of the venue profile (whitelisted fields) — refreshes list + detail. */
export function useUpdateVenueProfile(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: VenueProfileUpdateRequest) =>
      apiFetch<VenueDetailResponse>(`/venues/${venueId}`, { method: 'PATCH', body }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: VENUES_KEY }),
        client.invalidateQueries({ queryKey: ponudaKeys.venueDetail(venueId) }),
      ]);
    },
  });
}
