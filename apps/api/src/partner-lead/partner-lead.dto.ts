import { partnerLeadInputSchema, partnerLeadResultSchema } from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class PartnerLeadCreateDto extends createZodDto(
  partnerLeadInputSchema,
) {}
export class PartnerLeadResultDto extends createZodDto(
  partnerLeadResultSchema,
) {}
