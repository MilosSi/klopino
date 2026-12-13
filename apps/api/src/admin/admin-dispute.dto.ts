import {
  adminDisputeDetailSchema,
  adminDisputeResponseSchema,
  disputeOverrideRequestSchema,
  disputeQueueQuerySchema,
  disputeQueueResponseSchema,
  disputeResolveRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

// nestjs-zod DTOs: the global ZodValidationPipe validates the query DTO and
// the ZodSerializerInterceptor whitelists responses against the output DTOs.
export class DisputeQueueQueryDto extends createZodDto(
  disputeQueueQuerySchema,
) {}
export class DisputeQueueDto extends createZodDto(disputeQueueResponseSchema) {}
export class AdminDisputeDetailDto extends createZodDto(
  adminDisputeDetailSchema,
) {}
export class DisputeResolveDto extends createZodDto(
  disputeResolveRequestSchema,
) {}
export class DisputeOverrideDto extends createZodDto(
  disputeOverrideRequestSchema,
) {}
export class AdminDisputeResponseDto extends createZodDto(
  adminDisputeResponseSchema,
) {}
