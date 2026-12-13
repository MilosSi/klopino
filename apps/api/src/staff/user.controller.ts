import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  AvatarUploadTargetDto,
  AvatarUploadUrlDto,
  SelfProfileUpdateDto,
  StaffListDto,
  StaffListItemDto,
  StaffMeResponseDto,
  StaffUpdateDto,
  UserCreateDto,
  UserResponseDto,
} from './user.dto';
import { UserService } from './user.service';

/**
 * Staff user creation. No single `@Roles` gate decides authority —
 * the *anti-escalation* rule (canAssignRole) does, inside the service, using the
 * actor's session scope. The `@Roles` list here only excludes BUYER (a buyer
 * token must never reach staff creation): the four staff roles are allowed past
 * the guard, then the service decides whether THIS actor may mint THAT role in
 * THAT scope. Pure transport: validate → one service call → serialize (no
 * passwordHash).
 */
@Controller('users')
@Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
export class UserController {
  constructor(private readonly users: UserService) {}

  @Post()
  @ZodSerializerDto(UserResponseDto)
  create(@Body() dto: UserCreateDto, @CurrentUser() actor: StaffPrincipal) {
    return this.users.create(actor, dto);
  }

  // Self-scoped who-am-I: the web reads role/name to decide which nav to
  // OFFER — every actual access decision stays on the API guards.
  @Get('me')
  @ZodSerializerDto(StaffMeResponseDto)
  me(@CurrentUser() actor: StaffPrincipal) {
    return this.users.getMe(actor.userId);
  }

  // Self-service (every staff role, incl. VENUE_STAFF via the class @Roles):
  // edit your OWN name/photo. Declared BEFORE the `:id` routes — Express matches
  // in order, and `me` is not a UUID so `:id`'s ParseUUIDPipe would reject it
  // anyway. No id in the path → no IDOR surface (self-only by construction).
  @Patch('me')
  @ZodSerializerDto(StaffListItemDto)
  updateMe(
    @Body() dto: SelfProfileUpdateDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.users.updateMe(actor, dto);
  }

  @Post('me/avatar-upload-url')
  @ZodSerializerDto(AvatarUploadTargetDto)
  myAvatarUploadUrl(
    @Body() dto: AvatarUploadUrlDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.users.requestMyAvatarUploadUrl(actor, dto);
  }

  // Staff management — OWNER+ only at the guard (a worker never
  // lists colleagues); the per-venue authority decision lives in the service.
  @Get()
  @Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(StaffListDto)
  list(@CurrentUser() actor: StaffPrincipal) {
    return this.users.list(actor);
  }

  // Presigned upload target for the target user's profile photo. The client
  // uploads straight to storage, then confirms via PATCH { avatarKey }.
  @Post(':id/avatar-upload-url')
  @Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(AvatarUploadTargetDto)
  avatarUploadUrl(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AvatarUploadUrlDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.users.requestAvatarUploadUrl(actor, id, dto);
  }

  @Patch(':id')
  @Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(StaffListItemDto)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: StaffUpdateDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.users.update(actor, id, dto);
  }

  @Delete(':id/venues')
  @Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER')
  @HttpCode(204)
  offboard(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.users.offboard(actor, id);
  }

  // Remove the account from the chain (rotation): frees the email for the
  // person's next employer. Soft-delete — history stays.
  @Delete(':id')
  @Roles('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.users.remove(actor, id);
  }
}
