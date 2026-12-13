import {
  adminInvoiceItemSchema,
  adminInvoiceListQuerySchema,
  adminInvoiceListResponseSchema,
  adminInvoiceProjectionQuerySchema,
  adminInvoiceProjectionSchema,
  adminInvoiceStatementSchema,
  invoiceResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class InvoiceResponseDto extends createZodDto(invoiceResponseSchema) {}

export class AdminInvoiceListQueryDto extends createZodDto(
  adminInvoiceListQuerySchema,
) {}

export class AdminInvoiceListResponseDto extends createZodDto(
  adminInvoiceListResponseSchema,
) {}

export class AdminInvoiceItemDto extends createZodDto(adminInvoiceItemSchema) {}

export class AdminInvoiceStatementDto extends createZodDto(
  adminInvoiceStatementSchema,
) {}

export class AdminInvoiceProjectionQueryDto extends createZodDto(
  adminInvoiceProjectionQuerySchema,
) {}

export class AdminInvoiceProjectionDto extends createZodDto(
  adminInvoiceProjectionSchema,
) {}
