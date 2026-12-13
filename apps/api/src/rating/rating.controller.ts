import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentBuyer, Roles, type BuyerPrincipal } from '../auth/principal';
import { RatingCreateDto, RatingDto } from './rating.dto';
import { RatingService } from './rating.service';

@Controller()
export class RatingController {
  constructor(private readonly ratingsSvc: RatingService) {}

  @Post('me/ratings')
  @Roles('BUYER')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodSerializerDto(RatingDto)
  create(@Body() dto: RatingCreateDto, @CurrentBuyer() buyer: BuyerPrincipal) {
    return this.ratingsSvc.create(buyer.buyerId, dto);
  }
}
