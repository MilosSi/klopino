import { z } from 'zod';

// O14 — a buyer rates a COLLECTED bag, once, within the rating window. The
// buyerId comes from the session; the API re-checks ownership + status +
// window server-side (the schema only shapes the transport).
export const ratingCreateRequestSchema = z.object({
  reservationId: z.uuid(),
  stars: z.number().int().min(1).max(5),
});
export type RatingCreateRequest = z.infer<typeof ratingCreateRequestSchema>;

// Echo of the accepted rating — deliberately tiny (no row leakage; the list
// surfaces live on the reservation DTO as `rating`).
export const ratingResponseSchema = z.object({
  reservationId: z.uuid(),
  stars: z.number().int().min(1).max(5),
});
export type RatingResponse = z.infer<typeof ratingResponseSchema>;
