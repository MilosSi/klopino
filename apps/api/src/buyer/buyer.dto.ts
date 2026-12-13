import {
  buyerOfferResponseSchema,
  buyerReservationResponseSchema,
  buyerSwipeRequestSchema,
  offerBrowseQuerySchema,
  reservationCreateRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class OfferBrowseQueryDto extends createZodDto(offerBrowseQuerySchema) {}
export class BuyerOfferListDto extends createZodDto(
  z.array(buyerOfferResponseSchema),
) {}
export class ReservationCreateDto extends createZodDto(
  reservationCreateRequestSchema,
) {}
export class BuyerSwipeDto extends createZodDto(buyerSwipeRequestSchema) {}
export class BuyerReservationDto extends createZodDto(
  buyerReservationResponseSchema,
) {}
export class BuyerReservationListDto extends createZodDto(
  z.array(buyerReservationResponseSchema),
) {}
