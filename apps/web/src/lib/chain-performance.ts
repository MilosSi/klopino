import type { ChainPerformanceResponse, VenuePerformanceTrendResponse } from '@so/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api-client';

/** Chain Performance read — CHAIN_OWNER only; the query never fires without a chainId. */
export function useChainPerformance(chainId: string | null, from: string, to: string) {
  return useQuery({
    queryKey: ['chain-performance', chainId, from, to],
    enabled: chainId !== null,
    queryFn: () =>
      apiFetch<ChainPerformanceResponse>(`/chains/${chainId}/performance?from=${from}&to=${to}`),
    refetchInterval: 60_000,
  });
}

/** Lazy per-venue daily series for the detail dialog — fires only when a venue is open. */
export function useVenuePerformanceTrend(
  chainId: string | null,
  venueId: string | null,
  from: string,
  to: string,
) {
  return useQuery({
    queryKey: ['chain-performance-venue', chainId, venueId, from, to],
    enabled: chainId !== null && venueId !== null,
    queryFn: () =>
      apiFetch<VenuePerformanceTrendResponse>(
        `/chains/${chainId}/performance/venues/${venueId}?from=${from}&to=${to}`,
      ),
    refetchInterval: 60_000,
  });
}
