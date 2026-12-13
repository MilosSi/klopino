import {
  venueNoteCreateRequestSchema,
  venueNoteDayQuerySchema,
  venueNoteListQuerySchema,
  venueNotePageSchema,
  venueNoteResponseSchema,
  venueNoteUpdateRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class VenueNoteCreateDto extends createZodDto(
  venueNoteCreateRequestSchema,
) {}
export class VenueNoteUpdateDto extends createZodDto(
  venueNoteUpdateRequestSchema,
) {}
export class VenueNoteResponseDto extends createZodDto(
  venueNoteResponseSchema,
) {}
// Array DTO — a single-object serializer 500s on an array.
export class VenueNoteListDto extends createZodDto(
  z.array(venueNoteResponseSchema),
) {}
// The report envelope: a page of notes + the unpaged match total.
export class VenueNotePageDto extends createZodDto(venueNotePageSchema) {}
export class VenueNoteListQueryDto extends createZodDto(
  venueNoteListQuerySchema,
) {}
export class VenueNoteDayQueryDto extends createZodDto(
  venueNoteDayQuerySchema,
) {}
