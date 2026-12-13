import {
  dailyOfferAdjustRequestSchema,
  dailyOfferListQuerySchema,
  dailyOfferPublishRequestSchema,
  venueDailyOfferResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class DailyOfferAdjustDto extends createZodDto(
  dailyOfferAdjustRequestSchema,
) {}
export class DailyOfferPublishDto extends createZodDto(
  dailyOfferPublishRequestSchema,
) {}
export class VenueDailyOfferDto extends createZodDto(
  venueDailyOfferResponseSchema,
) {}
export class DailyOfferListQueryDto extends createZodDto(
  dailyOfferListQuerySchema,
) {}
// Array DTO — a single-object serializer 500s on an array (phases README).
export class VenueDailyOfferListDto extends createZodDto(
  z.array(venueDailyOfferResponseSchema),
) {}
