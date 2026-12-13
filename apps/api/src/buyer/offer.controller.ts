import { Controller, Get, Query } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/public.decorator';
import { BuyerOfferListDto, OfferBrowseQueryDto } from './buyer.dto';
import { BuyerOfferService } from './buyer-offer.service';

// Public browse: @Public() — a new user sees offers before logging in; the
// account wall is at reserve. Card is browse-safe (no PII). Auth is global/fail-closed
// app-wide, so this opt-out is explicit. Still covered by the global ThrottlerGuard.
@Public()
@Controller('offers')
export class OfferController {
  constructor(private readonly offers: BuyerOfferService) {}

  @Get()
  @ZodSerializerDto(BuyerOfferListDto)
  browse(@Query() query: OfferBrowseQueryDto) {
    return this.offers.browse(query);
  }
}
