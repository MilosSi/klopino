import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  AdminDisputeDetailDto,
  AdminDisputeResponseDto,
  DisputeOverrideDto,
  DisputeQueueDto,
  DisputeQueueQueryDto,
  DisputeResolveDto,
} from './admin-dispute.dto';
import { AdminDisputeService } from './admin-dispute.service';

@Controller('admin/disputes')
export class AdminDisputeController {
  constructor(private readonly svc: AdminDisputeService) {}

  @Get()
  @Roles('ADMIN')
  @ZodSerializerDto(DisputeQueueDto)
  queue(@Query() query: DisputeQueueQueryDto) {
    return this.svc.queue(query);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminDisputeDetailDto)
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.detail(id);
  }

  @Patch(':id/resolve-buyer')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminDisputeResponseDto)
  resolveBuyer(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DisputeResolveDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.resolveBuyer(admin.userId, id, dto);
  }

  @Patch(':id/resolve-venue')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminDisputeResponseDto)
  resolveVenue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DisputeResolveDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.resolveVenue(admin.userId, id, dto);
  }

  @Patch(':id/override')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminDisputeResponseDto)
  override(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DisputeOverrideDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.svc.override(admin.userId, id, dto);
  }
}
