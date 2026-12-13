import { deepHealthResponseSchema, healthResponseSchema } from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class HealthResponseDto extends createZodDto(healthResponseSchema) {}

export class DeepHealthResponseDto extends createZodDto(
  deepHealthResponseSchema,
) {}
