import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { ChainScopeGuard } from '../auth/chain-scope.guard';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import { InvoicePdfService } from '../billing/invoice-pdf.service';
import { InvoiceListDto } from '../billing/invoice-read.dto';
import { InvoiceService } from '../billing/invoice.service';
import {
  ChainSettingsResponseDto,
  ChainSettingsUpdateDto,
  LogoUploadTargetDto,
  LogoUploadUrlDto,
} from './chain-settings.dto';
import { ChainSettingsService } from './chain-settings.service';
import {
  OfferTemplateCreateDto,
  OfferTemplateResponseDto,
} from '../venue/offer-template.dto';
import { OfferTemplateService } from '../venue/offer-template.service';

@Controller('chains')
@UseGuards(ChainScopeGuard)
export class ChainController {
  constructor(
    private readonly templates: OfferTemplateService,
    private readonly invoices: InvoiceService,
    private readonly invoicePdf: InvoicePdfService,
    private readonly settings: ChainSettingsService,
  ) {}

  @Post(':chainId/offer-templates')
  @Roles('CHAIN_OWNER')
  @ZodSerializerDto(OfferTemplateResponseDto)
  createChainDefault(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @Body() dto: OfferTemplateCreateDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.templates.createChainDefault(chainId, user, dto);
  }

  // Owner-facing chain settings — CHAIN_OWNER only;
  // ChainScopeGuard already proved the session chain IS :chainId; the service
  // query ALSO scopes by chainId (foreign resource under one's own chain → 404).
  @Get(':chainId/settings')
  @Roles('CHAIN_OWNER')
  @ZodSerializerDto(ChainSettingsResponseDto)
  getSettings(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.settings.get(user, chainId);
  }

  @Patch(':chainId/settings')
  @Roles('CHAIN_OWNER')
  @ZodSerializerDto(ChainSettingsResponseDto)
  updateSettings(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @Body() dto: ChainSettingsUpdateDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.settings.update(user, chainId, dto);
  }

  @Post(':chainId/logo-upload-url')
  @Roles('CHAIN_OWNER')
  @ZodSerializerDto(LogoUploadTargetDto)
  logoUploadUrl(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @Body() dto: LogoUploadUrlDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.settings.requestLogoUploadUrl(user, chainId, dto);
  }

  @Get(':chainId/invoices')
  @Roles('CHAIN_OWNER')
  @ZodSerializerDto(InvoiceListDto)
  listInvoices(@Param('chainId', new ParseUUIDPipe()) chainId: string) {
    return this.invoices.listForChain(chainId);
  }

  // Owner download. ChainScopeGuard gates the route (session chain must
  // BE :chainId); the service ALSO scopes the invoice query by chainId, so a
  // foreign invoice id under the owner's own chainId is a 404, never a leak.
  @Get(':chainId/invoices/:id/pdf')
  @Roles('CHAIN_OWNER')
  @Header('Cache-Control', 'no-store')
  async invoicePdfDownload(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const file = await this.invoicePdf.chainPdf(chainId, id);
    return new StreamableFile(file.content, {
      type: 'application/pdf',
      disposition: `attachment; filename="${file.filename}"`,
    });
  }
}
