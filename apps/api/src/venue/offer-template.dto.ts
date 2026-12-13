import {
  bagCategoryLimitResponseSchema,
  offerTemplateCreateRequestSchema,
  offerTemplateResponseSchema,
  offerTemplateUpdateRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class OfferTemplateCreateDto extends createZodDto(
  offerTemplateCreateRequestSchema,
) {}
export class OfferTemplateUpdateDto extends createZodDto(
  offerTemplateUpdateRequestSchema,
) {}
export class OfferTemplateResponseDto extends createZodDto(
  offerTemplateResponseSchema,
) {}
export class OfferTemplateListDto extends createZodDto(
  z.array(offerTemplateResponseSchema),
) {}
export class BagCategoryLimitListDto extends createZodDto(
  z.array(bagCategoryLimitResponseSchema),
) {}
