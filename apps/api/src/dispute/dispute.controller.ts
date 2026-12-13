import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentBuyer, Roles, type BuyerPrincipal } from '../auth/principal';
import {
  BuyerDisputeDto,
  BuyerDisputeListDto,
  DisputeOpenDto,
  UploadTargetDto,
  UploadUrlDto,
} from './dispute.dto';
import { DisputeService } from './dispute.service';

@Controller()
export class DisputeController {
  constructor(private readonly disputes: DisputeService) {}

  @Get('me/disputes')
  @Roles('BUYER')
  @ZodSerializerDto(BuyerDisputeListDto)
  listMine(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.disputes.listMine(buyer.buyerId);
  }

  @Post('me/disputes/upload-url')
  @Roles('BUYER')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodSerializerDto(UploadTargetDto)
  uploadUrl(@Body() dto: UploadUrlDto, @CurrentBuyer() buyer: BuyerPrincipal) {
    return this.disputes.requestUploadUrl(buyer.buyerId, dto);
  }

  @Post('reservations/:id/dispute')
  @Roles('BUYER')
  @ZodSerializerDto(BuyerDisputeDto)
  open(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DisputeOpenDto,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.disputes.open(buyer.buyerId, id, dto);
  }
}
