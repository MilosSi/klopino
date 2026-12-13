import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  AdminBuyerDetailDto,
  AdminBuyerListQueryDto,
  AdminBuyerListResponseDto,
  BuyerBanDto,
} from './admin-buyer.dto';
import { AdminBuyerService } from './admin-buyer.service';

@Controller('admin/buyers')
export class AdminBuyerController {
  constructor(private readonly svc: AdminBuyerService) {}

  @Get()
  @Roles('ADMIN')
  @ZodSerializerDto(AdminBuyerListResponseDto)
  list(
    @Query() query: AdminBuyerListQueryDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.list(query, admin.userId);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminBuyerDetailDto)
  detail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.detail(id, admin.userId);
  }

  @Post(':id/ban')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminBuyerDetailDto)
  ban(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: BuyerBanDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.ban(admin.userId, id, dto);
  }

  @Delete(':id/strikes/:strikeId')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminBuyerDetailDto)
  removeStrike(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('strikeId', new ParseUUIDPipe()) strikeId: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.removeStrike(admin.userId, id, strikeId);
  }

  @Delete(':id/ban')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminBuyerDetailDto)
  unban(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.unban(admin.userId, id);
  }
}
