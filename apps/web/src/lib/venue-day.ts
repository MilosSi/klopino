import type {
  ConfirmReservationRequest,
  DailyOfferAdjustRequest,
  VenueCancelReservationRequest,
  VenueDailyOfferResponse,
  VenueReservationResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';

/**
 * JSON wire shape of a contracts type: Date fields arrive as ISO strings.
 * The hooks below revive them at the edge so the rest of the app only ever
 * sees the contracts types.
 */
type Wire<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K];
};

export function parseReservationWire(
  wire: Wire<VenueReservationResponse>,
): VenueReservationResponse {
  return {
    ...wire,
    swipeAt: wire.swipeAt === null ? null : new Date(wire.swipeAt),
    createdAt: new Date(wire.createdAt),
    windowStartUtc: new Date(wire.windowStartUtc),
    windowEndUtc: new Date(wire.windowEndUtc),
    noShowDeadlineUtc: new Date(wire.noShowDeadlineUtc),
  };
}

export function parseDailyOfferWire(wire: Wire<VenueDailyOfferResponse>): VenueDailyOfferResponse {
  return {
    ...wire,
    windowStartUtc: new Date(wire.windowStartUtc),
    windowEndUtc: new Date(wire.windowEndUtc),
  };
}

/** The counter screen must feel live without websockets: poll + refetch on focus. */
const LIVE_REFETCH_MS = 30_000;

export const dayKeys = {
  offer: (venueId: string) => ['venues', venueId, 'daily-offer'] as const,
  reservations: (venueId: string) => ['venues', venueId, 'reservations'] as const,
  // Distinct from `reservations` even when idle — sharing that key would leak
  // the full day list into the pickup panel via the query cache.
  lookup: (venueId: string, filter: LookupFilter | null) =>
    ['venues', venueId, 'reservation-lookup', filter?.kind ?? 'idle', filter?.value ?? ''] as const,
};

/**
 * ALL of today's offers for the venue (up to one per category, ladder-
 * ordered by the API) — `[]` when the day has none (empty state).
 */
export function useDailyOffers(venueId: string) {
  return useQuery({
    queryKey: dayKeys.offer(venueId),
    queryFn: async () => {
      const rows = await apiFetch<Wire<VenueDailyOfferResponse>[]>(
        `/venues/${venueId}/daily-offers`,
      );
      return rows.map(parseDailyOfferWire);
    },
    refetchInterval: LIVE_REFETCH_MS,
  });
}

/** All of today's reservations for the venue (the dashboard list + counts). */
export function useTodayReservations(venueId: string) {
  return useQuery({
    queryKey: dayKeys.reservations(venueId),
    queryFn: async () => {
      const rows = await apiFetch<Wire<VenueReservationResponse>[]>(
        `/venues/${venueId}/reservations`,
      );
      return rows.map(parseReservationWire);
    },
    refetchInterval: LIVE_REFETCH_MS,
  });
}

export type LookupFilter =
  | { readonly kind: 'code'; readonly value: string }
  | { readonly kind: 'phoneSuffix'; readonly value: string };

/**
 * Server-side pickup lookup: 4-digit code or 4–6 digit phone suffix (S9)
 * against today's reservations. Enabled only when a complete filter exists.
 */
export function useReservationLookup(venueId: string, filter: LookupFilter | null) {
  return useQuery({
    queryKey: dayKeys.lookup(venueId, filter),
    queryFn: async () => {
      if (!filter) return [];
      const param = filter.kind === 'code' ? 'code' : 'phoneSuffix';
      const rows = await apiFetch<Wire<VenueReservationResponse>[]>(
        `/venues/${venueId}/reservations?${param}=${encodeURIComponent(filter.value)}`,
      );
      return rows.map(parseReservationWire);
    },
    enabled: filter !== null,
  });
}

/** Every mutation refreshes the whole day: list, counts and bag inventory. */
async function invalidateDay(client: QueryClient, venueId: string): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: dayKeys.reservations(venueId) }),
    client.invalidateQueries({ queryKey: dayKeys.offer(venueId) }),
  ]);
}

export function useConfirmPickup(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      reservationId,
      collectedVia,
    }: {
      reservationId: string;
      collectedVia: ConfirmReservationRequest['collectedVia'];
    }) =>
      apiFetch<Wire<VenueReservationResponse>>(`/reservations/${reservationId}/confirm`, {
        method: 'POST',
        body: { collectedVia },
      }),
    onSuccess: () => invalidateDay(client, venueId),
  });
}

export function useMarkNoShow(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ reservationId }: { reservationId: string }) =>
      apiFetch<Wire<VenueReservationResponse>>(`/reservations/${reservationId}/no-show`, {
        method: 'POST',
      }),
    onSuccess: () => invalidateDay(client, venueId),
  });
}

/** Venue cancels a single RESERVED reservation with a mandatory reason. */
export function useVenueCancel(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      reservationId,
      reason,
      note,
    }: { reservationId: string } & VenueCancelReservationRequest) =>
      apiFetch<Wire<VenueReservationResponse>>(`/reservations/${reservationId}/venue-cancel`, {
        method: 'POST',
        body: note === undefined ? { reason } : { reason, note },
      }),
    onSuccess: () => invalidateDay(client, venueId),
  });
}

/**
 * Ad-hoc "objavi danas" (publish on demand): create TODAY's offers from the effective
 * template even on a day the template skips. Counts come from the template
 * Lines (the response is an ARRAY — one offer per line); the venue
 * adjusts afterwards with the existing stepper.
 */
export function usePublishToday(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<Wire<VenueDailyOfferResponse>[]>(`/venues/${venueId}/daily-offers`, {
        method: 'POST',
        body: {},
      }),
    onSuccess: () => invalidateDay(client, venueId),
  });
}

/**
 * "Danas N / danas ništa" — adjust total (0 closes, >0 publishes). Closing with
 * `cancelReservations` also VENUE_CANCELs every waiting reservation (the venue cancels the
 * day) and requires a `cancelReason` (+`cancelNote` for
 * OTHER) — those fields are sent only when set, so a plain adjust keeps its
 * original wire shape.
 */
export function useAdjustOffer(venueId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      offerId,
      bagCountTotal,
      cancelReservations,
      cancelReason,
      cancelNote,
    }: { offerId: string } & DailyOfferAdjustRequest) =>
      apiFetch<Wire<VenueDailyOfferResponse>>(`/daily-offers/${offerId}`, {
        method: 'PATCH',
        body:
          cancelReservations === true
            ? {
                bagCountTotal,
                cancelReservations,
                cancelReason,
                ...(cancelNote === undefined ? {} : { cancelNote }),
              }
            : { bagCountTotal },
      }),
    onSuccess: () => invalidateDay(client, venueId),
  });
}
