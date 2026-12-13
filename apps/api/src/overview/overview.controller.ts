import { Controller, Get, Query } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import { OverviewQueryDto, OverviewResponseDto } from './overview.dto';
import { OverviewService } from './overview.service';

/** Manager dashboard read — OWNER+ only; STAFF has no Pregled. */
@Controller('overview')
@Roles('CHAIN_OWNER', 'VENUE_OWNER')
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get()
  @ZodSerializerDto(OverviewResponseDto)
  get(@Query() query: OverviewQueryDto, @CurrentUser() user: StaffPrincipal) {
    return this.overview.get(user.userId, query);
  }
}
