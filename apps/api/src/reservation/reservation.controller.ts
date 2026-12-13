import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  ConfirmReservationDto,
  VenueCancelReservationDto,
  VenueReservationDto,
} from '../venue/venue-reservation.dto';
import { VenueReservationService } from '../venue/venue-reservation.service';

@Controller('reservations')
export class ReservationController {
  constructor(private readonly venueReservations: VenueReservationService) {}

  @Post(':id/confirm')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueReservationDto)
  confirm(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ConfirmReservationDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.venueReservations.confirm(id, user.userId, dto.collectedVia);
  }

  @Post(':id/no-show')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueReservationDto)
  noShow(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.venueReservations.noShow(id, user.userId);
  }

  @Post(':id/venue-cancel')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueReservationDto)
  venueCancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VenueCancelReservationDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.venueReservations.venueCancel(
      id,
      user.userId,
      dto.reason,
      dto.note,
    );
  }
}
