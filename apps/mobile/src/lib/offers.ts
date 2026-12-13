import type { BuyerOfferResponse, VenueType } from '@so/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import type { Wire } from './wire';

function reviveOffer(wire: Wire<BuyerOfferResponse>): BuyerOfferResponse {
  return {
    ...wire,
    windowStartUtc: new Date(wire.windowStartUtc),
    windowEndUtc: new Date(wire.windowEndUtc),
    cancellableUntil: new Date(wire.cancellableUntil),
  };
}

/** Public browse (no auth needed): today's offers, optionally by venue type. */
export function useOffers(type: VenueType | null) {
  return useQuery({
    queryKey: ['offers', type ?? 'ALL'] as const,
    queryFn: async () => {
      const query = type ? `?type=${type}` : '';
      const rows = await apiFetch<Wire<BuyerOfferResponse>[]>(`/offers${query}`);
      return rows.map(reviveOffer);
    },
  });
}
