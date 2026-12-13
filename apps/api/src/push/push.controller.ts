import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentBuyer, Roles, type BuyerPrincipal } from '../auth/principal';
import { FollowService } from './follow.service';
import { InboxService } from './inbox.service';
import { PushTokenService } from './push-token.service';
import {
  NotificationListDto,
  PushTokenRegisterDto,
  PushTokenUnregisterDto,
  VenueFollowListDto,
} from './push.dto';

@Controller('me')
@Roles('BUYER')
export class PushController {
  constructor(
    private readonly pushTokens: PushTokenService,
    private readonly follows: FollowService,
    private readonly inbox: InboxService,
  ) {}

  @Post('push-tokens')
  register(
    @Body() dto: PushTokenRegisterDto,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.pushTokens.register(buyer.buyerId, dto);
  }

  // POST (not DELETE) so the token travels in the body — tokens in URLs leak
  // into request logs.
  @Post('push-tokens/unregister')
  @HttpCode(204)
  unregister(
    @Body() dto: PushTokenUnregisterDto,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.pushTokens.unregister(buyer.buyerId, dto.token);
  }

  @Put('follows/:venueId')
  @HttpCode(204)
  follow(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.follows.follow(buyer.buyerId, venueId);
  }

  @Delete('follows/:venueId')
  @HttpCode(204)
  unfollow(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @CurrentBuyer() buyer: BuyerPrincipal,
  ) {
    return this.follows.unfollow(buyer.buyerId, venueId);
  }

  @Get('follows')
  @ZodSerializerDto(VenueFollowListDto)
  listFollows(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.follows.listMine(buyer.buyerId);
  }

  @Get('notifications')
  @ZodSerializerDto(NotificationListDto)
  listNotifications(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.inbox.listMine(buyer.buyerId);
  }

  @Post('notifications/seen')
  @HttpCode(204)
  markNotificationsSeen(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.inbox.markSeen(buyer.buyerId);
  }

  @Post('notifications/clear')
  @HttpCode(204)
  clearNotifications(@CurrentBuyer() buyer: BuyerPrincipal) {
    return this.inbox.clearAll(buyer.buyerId);
  }
}
