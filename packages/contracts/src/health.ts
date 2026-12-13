import { z } from 'zod';

/** Public liveness probe (GET /) — no auth, no inputs. */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/**
 * Deep readiness probe (GET /health/deep) — db, storage and per-cron staleness
 *. Whitelisted operational booleans/timestamps only: no connection
 * strings, no counts, no PII by construction. `degraded` is served with 503.
 */
export const deepHealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.boolean(),
  storage: z.boolean(),
  crons: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['ok', 'stale', 'never']),
      healthy: z.boolean(),
      lastSuccessAt: z.date().nullable(),
    }),
  ),
});
export type DeepHealthResponse = z.infer<typeof deepHealthResponseSchema>;
