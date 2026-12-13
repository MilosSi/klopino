import {
  adminBuyerDetailSchema,
  adminBuyerListQuerySchema,
  adminBuyerListResponseSchema,
  buyerBanRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class AdminBuyerDetailDto extends createZodDto(adminBuyerDetailSchema) {}
export class BuyerBanDto extends createZodDto(buyerBanRequestSchema) {}
export class AdminBuyerListQueryDto extends createZodDto(
  adminBuyerListQuerySchema,
) {}
export class AdminBuyerListResponseDto extends createZodDto(
  adminBuyerListResponseSchema,
) {}
