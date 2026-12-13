import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * The mock ingest's form fields — the same shape a real presigned POST carries
 * (the presign's `fields` echoed back plus the file part). Deliberately LOCAL,
 * not in @so/contracts: this is not an API boundary clients build against —
 * clients blindly echo `fields` from the upload-url response, exactly as they
 * would toward S3.
 */
export const mockUploadFieldsSchema = z.object({
  key: z.string().min(1).max(512),
  'Content-Type': z.string().max(255).optional(),
});

export class MockUploadFieldsDto extends createZodDto(mockUploadFieldsSchema) {}

export const mockUploadResponseSchema = z.object({ key: z.string() });

export class MockUploadResponseDto extends createZodDto(
  mockUploadResponseSchema,
) {}
