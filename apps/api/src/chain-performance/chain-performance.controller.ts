import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { ChainScopeGuard } from '../auth/chain-scope.guard';
import { Roles } from '../auth/principal';
import {
  ChainPerformanceQueryDto,
  ChainPerformanceResponseDto,
  VenuePerformanceTrendResponseDto,
} from './chain-performance.dto';
import { ChainPerformanceService } from './chain-performance.service';

/**
 * Chain Performance („Performanse") — CHAIN_OWNER only. ChainScopeGuard proves
 * the session chain IS the target chain (foreign chain → 404, never 403 — no
 * existence leak); the venue detail route additionally proves venue↔chain
 * membership in the service query.
 */
@Controller('chains/:chainId/performance')
@Roles('CHAIN_OWNER')
@UseGuards(ChainScopeGuard)
export class ChainPerformanceController {
  constructor(private readonly performance: ChainPerformanceService) {}

  @Get()
  @ZodSerializerDto(ChainPerformanceResponseDto)
  get(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @Query() query: ChainPerformanceQueryDto,
  ) {
    return this.performance.get(chainId, query);
  }

  @Get('venues/:venueId')
  @ZodSerializerDto(VenuePerformanceTrendResponseDto)
  venueTrend(
    @Param('chainId', new ParseUUIDPipe()) chainId: string,
    @Param('venueId', new ParseUUIDPipe()) venueId: string,
    @Query() query: ChainPerformanceQueryDto,
  ) {
    return this.performance.venueTrend(chainId, venueId, query);
  }
}
