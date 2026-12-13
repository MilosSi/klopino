import { z } from 'zod';

export const uploadUrlRequestSchema = z.object({
  contentType: z.string().min(1).max(120),
  ext: z.string().min(1).max(12),
});
export type UploadUrlRequest = z.infer<typeof uploadUrlRequestSchema>;

/** Echoed constraints so the FE can pre-filter (CLAUDE.md: rules as data). */
export const uploadConstraintsResponseSchema = z.object({
  prefix: z.string().optional(),
  allowedContentTypes: z.array(z.string()).optional(),
  maxBytes: z.number().int().optional(),
  dimensions: z
    .object({
      minW: z.number().int().optional(),
      minH: z.number().int().optional(),
      maxW: z.number().int().optional(),
      maxH: z.number().int().optional(),
      aspect: z.object({ ratio: z.number(), tolerance: z.number() }).optional(),
    })
    .optional(),
});

export const uploadTargetResponseSchema = z.object({
  url: z.string(),
  fields: z.record(z.string(), z.string()),
  key: z.string(),
  constraints: uploadConstraintsResponseSchema,
});
export type UploadTargetResponse = z.infer<typeof uploadTargetResponseSchema>;
