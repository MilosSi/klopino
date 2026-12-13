import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentBuyer, Roles, type BuyerPrincipal } from '../auth/principal';
import {
  PriorityTokenListDto,
  PriorityTokenTargetDto,
} from './priority-token.dto';
import { PriorityTokenService } from './priority-token.service';

@Controller()
export class PriorityTokenController {
  constructor(private readonly tokens: PriorityTokenService) {}

  @Get('me/priority-tokens')
  @Roles('BUYER')
  @ZodSerializerDto(PriorityTokenListDto)
  listMine(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.tokens.listMine(buyer.buyerId);
  }

  @Put('me/priority-tokens/:id/target')
  @Roles('BUYER')
  @ZodSerializerDto(PriorityTokenListDto)
  arm(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PriorityTokenTargetDto,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.tokens.arm(buyer.buyerId, id, dto.venueId);
  }

  @Delete('me/priority-tokens/:id/target')
  @Roles('BUYER')
  @ZodSerializerDto(PriorityTokenListDto)
  disarm(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.tokens.disarm(buyer.buyerId, id);
  }
}
