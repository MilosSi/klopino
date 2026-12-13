import {
  ratingCreateRequestSchema,
  type RatingCreateRequest,
  type RatingResponse,
} from '@so/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { RESERVATIONS_KEY } from './reservations';

/**
 * O14: rate a collected bag (1–5, one shot). Eligibility arrives as data on
 * the reservation (`rateableUntil` — see canRate); failures surface as stable
 * codes (RATING_CLOSED / RATING_EXISTS / RATING_NOT_COLLECTED) via error-text.
 */
export function useRateReservation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: RatingCreateRequest) =>
      apiFetch<RatingResponse>('/me/ratings', {
        method: 'POST',
        body: ratingCreateRequestSchema.parse(input),
      }),
    onSuccess: () => {
      // The reservation rows carry rating/rateableUntil; the venue average on
      // /offers may shift too.
      void client.invalidateQueries({ queryKey: RESERVATIONS_KEY });
      void client.invalidateQueries({ queryKey: ['offers'] });
    },
  });
}
