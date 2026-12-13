import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  BagCategoryLimitListDto,
  OfferTemplateResponseDto,
  OfferTemplateUpdateDto,
} from './offer-template.dto';
import { OfferTemplateService } from './offer-template.service';

@Controller('offer-templates')
export class OfferTemplateController {
  constructor(private readonly templates: OfferTemplateService) {}

  @Patch(':id')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(OfferTemplateResponseDto)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: OfferTemplateUpdateDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.templates.update(id, user, dto);
  }

  @Delete(':id')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @HttpCode(204)
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: StaffPrincipal,
  ): Promise<void> {
    await this.templates.remove(id, user);
  }
}

/**
 * The platform category price ranges — read-only seeded data every
 * staff member may see (the wizard shows the range next to the price field).
 */
@Controller('bag-categories')
export class BagCategoryController {
  constructor(private readonly templates: OfferTemplateService) {}

  @Get()
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(BagCategoryLimitListDto)
  list() {
    return this.templates.listBagCategories();
  }
}
