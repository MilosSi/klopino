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
import { VenueService } from '../venue/venue.service';
import {
  AdminVenueDetailDto,
  AdminVenueListDto,
  AdminVenueListQueryDto,
  VenueLifecycleDto,
  VenueTrialAdjustDto,
} from './admin-venue.dto';

@Controller('admin/venues')
export class AdminVenueController {
  constructor(private readonly venues: VenueService) {}

  @Get()
  @Roles('ADMIN')
  @ZodSerializerDto(AdminVenueListDto)
  list(@Query() query: AdminVenueListQueryDto) {
    return this.venues.adminList(query);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminVenueDetailDto)
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.venues.adminDetail(id);
  }

  @Patch(':id/suspend')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminVenueDetailDto)
  async suspend(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VenueLifecycleDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.venues.suspend(admin.userId, id, dto);
    return this.venues.adminDetail(id);
  }

  @Patch(':id/reactivate')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminVenueDetailDto)
  async reactivate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.venues.reactivate(admin.userId, id);
    return this.venues.adminDetail(id);
  }

  // Manual per-venue trial adjust („Podesi probni period").
  @Patch(':id/trial')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminVenueDetailDto)
  async adjustTrial(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VenueTrialAdjustDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.venues.adjustTrial(admin.userId, id, dto);
    return this.venues.adminDetail(id);
  }

  @Patch(':id/terminate')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminVenueDetailDto)
  async terminate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VenueLifecycleDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.venues.terminate(admin.userId, id, dto);
    return this.venues.adminDetail(id);
  }
}
