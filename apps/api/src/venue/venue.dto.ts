import {
  venueCreateRequestSchema,
  venueDetailResponseSchema,
  venueProfileUpdateRequestSchema,
  venuePublicSchema,
  venueStaffListItemSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// nestjs-zod DTOs: the ZodValidationPipe validates requests against these and
// the ZodSerializerInterceptor whitelists responses — single source from
// @so/contracts (which derives from the Drizzle schema).
//
// Responses use the browse-safe venuePublicSchema so PII/business metrics can
// never leak. A scoped owner/admin detail endpoint (with pib etc.) is a
// separate authenticated route.
export class VenueCreateDto extends createZodDto(venueCreateRequestSchema) {}
export class VenueResponseDto extends createZodDto(venuePublicSchema) {}
// GET /venues is staff-only (RolesGuard) — its list item additionally carries
// trialEndsAt for the venue-shell „Probni period" pill.
export class VenueListDto extends createZodDto(
  z.array(venueStaffListItemSchema),
) {}

// Owner-level detail + bounded update DTOs.
export class VenueDetailDto extends createZodDto(venueDetailResponseSchema) {}
export class VenueProfileUpdateDto extends createZodDto(
  venueProfileUpdateRequestSchema,
) {}
