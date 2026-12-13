import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  AdminInvoiceItemDto,
  AdminInvoiceListQueryDto,
  AdminInvoiceListResponseDto,
  AdminInvoiceProjectionDto,
  AdminInvoiceProjectionQueryDto,
  AdminInvoiceStatementDto,
  InvoiceResponseDto,
} from './admin-invoice.dto';
import { AdminInvoiceService } from './admin-invoice.service';

@Controller('admin/invoices')
export class AdminInvoiceController {
  constructor(private readonly svc: AdminInvoiceService) {}

  @Get()
  @Roles('ADMIN')
  @ZodSerializerDto(AdminInvoiceListResponseDto)
  list(@Query() query: AdminInvoiceListQueryDto) {
    return this.svc.list(query);
  }

  @Get('projection')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminInvoiceProjectionDto)
  projection(@Query() query: AdminInvoiceProjectionQueryDto) {
    return this.svc.projection(query);
  }

  @Get(':id/statement')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminInvoiceStatementDto)
  statement(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.statement(id);
  }

  @Get(':id/pdf')
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  async pdf(@Param('id', new ParseUUIDPipe()) id: string) {
    const file = await this.svc.statementPdf(id);
    return new StreamableFile(file.content, {
      type: 'application/pdf',
      disposition: `attachment; filename="${file.filename}"`,
    });
  }

  @Patch(':id/issue')
  @Roles('ADMIN')
  @ZodSerializerDto(InvoiceResponseDto)
  issue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.issue(admin.userId, id);
  }

  @Patch(':id/recompute')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminInvoiceItemDto)
  recompute(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.recompute(admin.userId, id);
  }

  @Patch(':id/mark-paid')
  @Roles('ADMIN')
  @ZodSerializerDto(InvoiceResponseDto)
  markPaid(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.markPaid(admin.userId, id);
  }
}
