import {
  confirmReservationRequestSchema,
  reservationLookupQuerySchema,
  venueCancelReservationRequestSchema,
  venueReservationResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ReservationLookupQueryDto extends createZodDto(
  reservationLookupQuerySchema,
) {}
export class ConfirmReservationDto extends createZodDto(
  confirmReservationRequestSchema,
) {}
export class VenueCancelReservationDto extends createZodDto(
  venueCancelReservationRequestSchema,
) {}
export class VenueReservationDto extends createZodDto(
  venueReservationResponseSchema,
) {}
export class VenueReservationListDto extends createZodDto(
  z.array(venueReservationResponseSchema),
) {}
