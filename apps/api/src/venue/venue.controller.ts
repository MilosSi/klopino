import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  StatementQueryDto,
  StatementResponseDto,
} from '../billing/invoice-read.dto';
import { InvoiceService } from '../billing/invoice.service';
import {
  VenueCreateDto,
  VenueDetailDto,
  VenueListDto,
  VenueProfileUpdateDto,
  VenueResponseDto,
} from './venue.dto';
import {
  ReservationLookupQueryDto,
  VenueReservationListDto,
} from './venue-reservation.dto';
import {
  OfferTemplateCreateDto,
  OfferTemplateListDto,
  OfferTemplateResponseDto,
} from './offer-template.dto';
import {
  DailyOfferListQueryDto,
  DailyOfferPublishDto,
  VenueDailyOfferListDto,
} from '../offer/offer.dto';
import { OfferService } from '../offer/offer.service';
import { OfferTemplateService } from './offer-template.service';
import { VenueReservationService } from './venue-reservation.service';
import { VenueService } from './venue.service';

@Controller('venues')
export class VenueController {
  constructor(
    private readonly venues: VenueService,
    private readonly venueReservations: VenueReservationService,
    private readonly templates: OfferTemplateService,
    private readonly invoices: InvoiceService,
    private readonly offers: OfferService,
  ) {}

  @Post()
  @Roles('CHAIN_OWNER')
  @ZodSerializerDto(VenueResponseDto)
  create(@Body() dto: VenueCreateDto, @CurrentUser() user: StaffPrincipal) {
    // chainId from the session scope, never the body.
    return this.venues.create(dto, user.chainId);
  }

  @Get(':venueId/reservations')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueReservationListDto)
  listReservations(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Query() query: ReservationLookupQueryDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.venueReservations.listForVenue(venueId, user.userId, query);
  }

  @Get()
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueListDto)
  list(@CurrentUser() user: StaffPrincipal) {
    // Scope resolution lives in the service; controller stays pure transport.
    return this.venues.listForUser(user.userId);
  }

  // Two-segment paths — declared before the bare `:id` wildcard so NestJS
  // matches the more specific routes first.
  @Get(':venueId/statement')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(StatementResponseDto)
  statement(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Query() query: StatementQueryDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.invoices.statementFor(venueId, user.userId, query.period);
  }

  // Ad-hoc "objavi danas" (GTM §3.2): same roles as the daily adjust — the
  // register worker may publish too. Returns the ARRAY of created offers
  // (one per template line) — hence the list DTO.
  @Post(':venueId/daily-offers')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueDailyOfferListDto)
  publishToday(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Body() dto: DailyOfferPublishDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.offers.publishTodayForVenue(venueId, user.userId, dto);
  }

  @Get(':venueId/daily-offers')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF')
  @ZodSerializerDto(VenueDailyOfferListDto)
  listDailyOffers(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Query() query: DailyOfferListQueryDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.offers.listForVenue(venueId, user.userId, query.date);
  }

  @Get(':venueId/offer-templates')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(OfferTemplateListDto)
  listTemplates(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.templates.listForVenue(venueId, user);
  }

  @Post(':venueId/offer-templates')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(OfferTemplateResponseDto)
  createTemplate(
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Body() dto: OfferTemplateCreateDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.templates.createVenueOverride(venueId, user, dto);
  }

  // NOTE: declared after @Get(':venueId/reservations') so the more specific
  // path is matched first by NestJS before the bare `:id` wildcard.
  @Get(':id')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(VenueDetailDto)
  detail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.venues.getDetail(id, user.userId);
  }

  @Patch(':id')
  @Roles('CHAIN_OWNER', 'VENUE_OWNER')
  @ZodSerializerDto(VenueDetailDto)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VenueProfileUpdateDto,
    @CurrentUser() user: StaffPrincipal,
  ) {
    return this.venues.updateProfile(id, user.userId, dto);
  }
}
