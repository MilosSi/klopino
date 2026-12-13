import {
  billingItemResponseSchema,
  invoiceResponseSchema,
  statementQuerySchema,
  statementResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class InvoiceListDto extends createZodDto(
  z.array(invoiceResponseSchema),
) {}
export class BillingItemListDto extends createZodDto(
  z.array(billingItemResponseSchema),
) {}
export class StatementQueryDto extends createZodDto(statementQuerySchema) {}
export class StatementResponseDto extends createZodDto(
  statementResponseSchema,
) {}
