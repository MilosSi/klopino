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
  Query,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  VenueNoteCreateDto,
  VenueNoteDayQueryDto,
  VenueNoteListDto,
  VenueNoteListQueryDto,
  VenueNotePageDto,
  VenueNoteResponseDto,
  VenueNoteUpdateDto,
} from './note.dto';
import { NoteService } from './note.service';

// Venue notes ("Napomene"). Owners (chain/venue) author and manage; the one
// staff-readable route is the Danas strip below. The class-level @Roles is
// OWNER+; the strip overrides it to also admit VENUE_STAFF. Every access
// decision is re-checked in the service against the actor's session scope.
@Controller()
@Roles('CHAIN_OWNER', 'VENUE_OWNER')
export class NoteController {
  constructor(private readonly notes: NoteService) {}

  // The Danas strip — the ONE staff-readable route.
  @Get('venues/:venueId/notes')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueNoteListDto)
  listForVenue(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Query() query: VenueNoteDayQueryDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.notes.listForVenue(actor, venueId, query.date);
  }

  @Get('venue-notes')
  @ZodSerializerDto(VenueNotePageDto)
  list(
    @Query() query: VenueNoteListQueryDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.notes.listForScope(actor, query);
  }

  @Post('venue-notes')
  @ZodSerializerDto(VenueNoteResponseDto)
  create(
    @Body() dto: VenueNoteCreateDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.notes.create(actor, dto);
  }

  @Patch('venue-notes/:id')
  @ZodSerializerDto(VenueNoteResponseDto)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VenueNoteUpdateDto,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.notes.update(actor, id, dto);
  }

  @Delete('venue-notes/:id')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffPrincipal,
  ) {
    return this.notes.remove(actor, id);
  }
}
