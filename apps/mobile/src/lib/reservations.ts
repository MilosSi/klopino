import {
  buyerSwipeRequestSchema,
  reservationCreateRequestSchema,
  type BuyerReservationResponse,
  type BuyerSwipeRequest,
  type ReservationCreateRequest,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import type { Wire } from './wire';

export const RESERVATIONS_KEY = ['reservations', 'mine'] as const;

export function reviveReservation(wire: Wire<BuyerReservationResponse>): BuyerReservationResponse {
  return {
    ...wire,
    windowStartUtc: new Date(wire.windowStartUtc),
    windowEndUtc: new Date(wire.windowEndUtc),
    cancellableUntil: new Date(wire.cancellableUntil),
    collectableUntil: new Date(wire.collectableUntil),
    disputableUntil: wire.disputableUntil ? new Date(wire.disputableUntil) : null,
    rateableUntil: wire.rateableUntil ? new Date(wire.rateableUntil) : null,
    swipeAt: wire.swipeAt ? new Date(wire.swipeAt) : null,
  };
}

/** The buyer's own reservations (newest first) — the Rezervacija tab's data. */
export function useMyReservations() {
  return useQuery({
    queryKey: RESERVATIONS_KEY,
    queryFn: async () => {
      const rows = await apiFetch<Wire<BuyerReservationResponse>[]>('/me/reservations');
      return rows.map(reviveReservation);
    },
  });
}

/** Shared post-mutation refresh: my list + offer bag counts both changed. */
function useRefreshAfterReservationChange() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: RESERVATIONS_KEY });
    void client.invalidateQueries({ queryKey: ['offers'] });
  };
}

/**
 * Reserve a bag. Failures surface as ApiError with a stable code the screen
 * routes on: RESERVATION_EMAIL_UNVERIFIED → verify-email; the rest → i18n copy.
 */
export function useReserve() {
  const refresh = useRefreshAfterReservationChange();
  return useMutation({
    mutationFn: async (input: ReservationCreateRequest) => {
      const wire = await apiFetch<Wire<BuyerReservationResponse>>('/reservations', {
        method: 'POST',
        body: reservationCreateRequestSchema.parse(input),
      });
      return reviveReservation(wire);
    },
    onSuccess: refresh,
  });
}

/** Cancel own reservation — allowed until the API-provided cancellableUntil. */
export function useCancelReservation() {
  const refresh = useRefreshAfterReservationChange();
  return useMutation({
    mutationFn: async (reservationId: string) => {
      const wire = await apiFetch<Wire<BuyerReservationResponse>>(
        `/reservations/${reservationId}/cancel`,
        { method: 'POST' },
      );
      return reviveReservation(wire);
    },
    onSuccess: refresh,
  });
}

/** Swipe "preuzeo/la sam" — GPS crosses as metadata; the server clock decides. */
export function useSwipeReservation() {
  const refresh = useRefreshAfterReservationChange();
  return useMutation({
    mutationFn: async (input: { reservationId: string } & BuyerSwipeRequest) => {
      const { reservationId, ...coords } = input;
      const wire = await apiFetch<Wire<BuyerReservationResponse>>(
        `/reservations/${reservationId}/swipe`,
        { method: 'POST', body: buyerSwipeRequestSchema.parse(coords) },
      );
      return reviveReservation(wire);
    },
    onSuccess: refresh,
  });
}
