import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentBuyer, Roles, type BuyerPrincipal } from '../auth/principal';
import { BuyerReservationService } from './buyer-reservation.service';
import {
  BuyerReservationDto,
  BuyerSwipeDto,
  ReservationCreateDto,
} from './buyer.dto';

@Controller('reservations')
export class BuyerReservationController {
  constructor(private readonly buyerReservations: BuyerReservationService) {}

  @Post()
  @Roles('BUYER')
  @ZodSerializerDto(BuyerReservationDto)
  reserve(
    @Body() dto: ReservationCreateDto,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.buyerReservations.reserve(buyer.buyerId, dto.dailyOfferId);
  }

  @Post(':id/cancel')
  @Roles('BUYER')
  @ZodSerializerDto(BuyerReservationDto)
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.buyerReservations.cancel(buyer.buyerId, id);
  }

  @Post(':id/swipe')
  @Roles('BUYER')
  @ZodSerializerDto(BuyerReservationDto)
  swipe(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: BuyerSwipeDto,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.buyerReservations.swipe(buyer.buyerId, id, dto);
  }
}
