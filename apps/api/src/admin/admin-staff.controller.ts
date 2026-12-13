import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  AdminStaffCreateDto,
  AdminStaffItemDto,
  AdminStaffListDto,
  AdminStaffListQueryDto,
} from './admin-staff.dto';
import { AdminStaffService } from './admin-staff.service';

// „Zaposleni": the platform team. ADMIN-only, IP-allowlistable
// like the rest of the admin surface. Pure transport: validate → one service
// call → serialize through the whitelisting DTO.
@Controller('admin/staff')
export class AdminStaffController {
  constructor(private readonly staff: AdminStaffService) {}

  @Get()
  @Roles('ADMIN')
  @ZodSerializerDto(AdminStaffListDto)
  list(
    @Query() query: AdminStaffListQueryDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.staff.list(admin.userId, query);
  }

  @Post()
  @Roles('ADMIN')
  @ZodSerializerDto(AdminStaffItemDto)
  create(
    @Body() dto: AdminStaffCreateDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.staff.create(admin.userId, dto);
  }

  @Post(':id/resend-invite')
  @Roles('ADMIN')
  resendInvite(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.staff.resendInvite(admin.userId, id);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  offboard(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.staff.offboard(admin.userId, id);
  }
}
