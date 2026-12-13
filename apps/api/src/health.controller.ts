import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@so/contracts';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from './auth/public.decorator';
import { HealthResponseDto } from './health.dto';

/** Public liveness probe — also the unauthenticated target for e2e probes. */
@Controller()
export class HealthController {
  @Public()
  @Get()
  @ZodSerializerDto(HealthResponseDto)
  get(): HealthResponse {
    return { status: 'ok' };
  }
}
