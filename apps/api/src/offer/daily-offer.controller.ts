import { Body, Controller, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import { DailyOfferAdjustDto, VenueDailyOfferDto } from './offer.dto';
import { OfferService } from './offer.service';

@Controller('daily-offers')
export class DailyOfferController {
  constructor(private readonly offers: OfferService) {}

  @Patch(':id')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueDailyOfferDto)
  adjust(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DailyOfferAdjustDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.offers.adjustDailyOffer(id, user.userId, dto);
  }
}
