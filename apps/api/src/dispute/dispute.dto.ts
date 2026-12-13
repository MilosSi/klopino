import {
  buyerDisputeResponseSchema,
  disputeOpenRequestSchema,
  uploadTargetResponseSchema,
  uploadUrlRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class UploadUrlDto extends createZodDto(uploadUrlRequestSchema) {}
export class UploadTargetDto extends createZodDto(uploadTargetResponseSchema) {}
export class DisputeOpenDto extends createZodDto(disputeOpenRequestSchema) {}
export class BuyerDisputeDto extends createZodDto(buyerDisputeResponseSchema) {}
export class BuyerDisputeListDto extends createZodDto(
  z.array(buyerDisputeResponseSchema),
) {}
