import { PRIORITY_TOKEN_SOURCES } from '@so/domain';
import { z } from 'zod';

// O13 — the buyer's priority tokens. Aiming/disarming is the only writable
// surface; earning and consuming happen server-side (venue wrongs + publish).
export const priorityTokenResponseSchema = z.object({
  id: z.uuid(),
  source: z.enum(PRIORITY_TOKEN_SOURCES),
  expiresAt: z.date(),
  // Armed = aimed at a venue, waiting for its next publish; null = unaimed.
  target: z
    .object({
      venueId: z.uuid(),
      venueName: z.string(),
    })
    .nullable(),
});
export type PriorityTokenResponse = z.infer<typeof priorityTokenResponseSchema>;

export const priorityTokenTargetRequestSchema = z.object({
  venueId: z.uuid(),
});
export type PriorityTokenTargetRequest = z.infer<typeof priorityTokenTargetRequestSchema>;
