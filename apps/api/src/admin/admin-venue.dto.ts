import {
  adminVenueDetailSchema,
  adminVenueListQuerySchema,
  adminVenueListResponseSchema,
  venueLifecycleRequestSchema,
  venueTrialAdjustRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

// nestjs-zod DTOs: the global ZodValidationPipe validates the query DTO and
// the ZodSerializerInterceptor whitelists responses against the output DTOs.
export class AdminVenueListQueryDto extends createZodDto(
  adminVenueListQuerySchema,
) {}

export class AdminVenueListDto extends createZodDto(
  adminVenueListResponseSchema,
) {}

export class AdminVenueDetailDto extends createZodDto(adminVenueDetailSchema) {}

export class VenueLifecycleDto extends createZodDto(
  venueLifecycleRequestSchema,
) {}

// Manual per-venue trial end adjustment (null clears the trial).
export class VenueTrialAdjustDto extends createZodDto(
  venueTrialAdjustRequestSchema,
) {}
