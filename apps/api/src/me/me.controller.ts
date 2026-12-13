import { Controller, Get } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentBuyer, Roles, type BuyerPrincipal } from '../auth/principal';
import { BuyerReservationListDto } from '../buyer/buyer.dto';
import { BuyerReservationService } from '../buyer/buyer-reservation.service';
import { MeResponseDto } from './me.dto';
import { MeService } from './me.service';

@Controller('me')
@Roles('BUYER')
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly buyerReservations: BuyerReservationService,
  ) {}

  @Get()
  @ZodSerializerDto(MeResponseDto)
  get(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.me.get(buyer.buyerId);
  }

  @Get('reservations')
  @ZodSerializerDto(BuyerReservationListDto)
  reservations(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.buyerReservations.listMine(buyer.buyerId);
  }
}
