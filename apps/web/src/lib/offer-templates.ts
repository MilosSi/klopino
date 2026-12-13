import type {
  BagCategoryLimitResponse,
  OfferTemplateCreateRequest,
  OfferTemplateResponse,
  OfferTemplateUpdateRequest,
  VenueDetailResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';

/** JSON wire shape: Date fields arrive as ISO strings (same idea as venue-day). */
type Wire<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K];
};

export function parseTemplateWire(wire: Wire<OfferTemplateResponse>): OfferTemplateResponse {
  return {
    ...wire,
    createdAt: new Date(wire.createdAt),
    updatedAt: new Date(wire.updatedAt),
  };
}

export const ponudaKeys = {
  // One namespace for ALL template lists: a chain-default edit changes every
  // venue's list, so mutations invalidate the whole prefix.
  templates: (venueId: string) => ['offer-templates', venueId] as const,
  venueDetail: (venueId: string) => ['venue-detail', venueId] as const,
};

/** The venue's effective template pair: its override + the chain default. */
export function useVenueTemplates(venueId: string) {
  return useQuery({
    queryKey: ponudaKeys.templates(venueId),
    queryFn: async () => {
      const rows = await apiFetch<Wire<OfferTemplateResponse>[]>(
        `/venues/${venueId}/offer-templates`,
      );
      return rows.map(parseTemplateWire);
    },
    // A caller may pass '' before a venue id exists (e.g. reading the chain
    // default from the first venue's list) — don't fire GET /venues//… then.
    enabled: venueId.length > 0,
  });
}

/**
 * The platform price ranges per category, ladder-ordered. Seeded data
 * that changes only with a deploy — cache it for the whole session.
 */
export function useBagCategories() {
  return useQuery({
    queryKey: ['bag-categories'],
    queryFn: () => apiFetch<BagCategoryLimitResponse[]>('/bag-categories'),
    staleTime: Infinity,
  });
}

/** Owner detail read — the only source of `usesChainDefault` (list is public-shape). */
export function useVenueDetail(venueId: string) {
  return useQuery({
    queryKey: ponudaKeys.venueDetail(venueId),
    queryFn: () => apiFetch<VenueDetailResponse>(`/venues/${venueId}`),
  });
}

async function invalidatePonuda(
  client: ReturnType<typeof useQueryClient>,
  venueId?: string,
): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: ['offer-templates'] }),
    ...(venueId ? [client.invalidateQueries({ queryKey: ponudaKeys.venueDetail(venueId) })] : []),
  ]);
}

export function useCreateOverride(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: OfferTemplateCreateRequest) =>
      apiFetch<Wire<OfferTemplateResponse>>(`/venues/${venueId}/offer-templates`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => invalidatePonuda(client, venueId),
  });
}

export function useCreateChainDefault(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: OfferTemplateCreateRequest) =>
      apiFetch<Wire<OfferTemplateResponse>>(`/chains/${chainId}/offer-templates`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => invalidatePonuda(client),
  });
}

export function useUpdateTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ templateId, body }: { templateId: string; body: OfferTemplateUpdateRequest }) =>
      apiFetch<Wire<OfferTemplateResponse>>(`/offer-templates/${templateId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => invalidatePonuda(client),
  });
}

export function useDeleteTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ templateId }: { templateId: string }) =>
      apiFetch<undefined>(`/offer-templates/${templateId}`, { method: 'DELETE' }),
    onSuccess: () => invalidatePonuda(client),
  });
}

/** The offer-source switch: chain default ⇄ the venue's own override. */
export function useSetOfferSource(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ usesChainDefault }: { usesChainDefault: boolean }) =>
      apiFetch<VenueDetailResponse>(`/venues/${venueId}`, {
        method: 'PATCH',
        body: { usesChainDefault },
      }),
    onSuccess: () => invalidatePonuda(client, venueId),
  });
}
