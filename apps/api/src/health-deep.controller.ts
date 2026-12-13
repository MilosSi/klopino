import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { DeepHealthResponse } from '@so/contracts';
import type { Response } from 'express';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from './auth/public.decorator';
import { DeepHealthResponseDto } from './health.dto';
import { HealthDeepService } from './health-deep.service';

/**
 * Public readiness probe for uptime monitors — degraded is served with
 * 503 so a dead cron (the silent auto-close failure) pages like an outage.
 * Operational booleans only; no PII, no internals (see the contract schema).
 */
@Controller('health')
export class HealthDeepController {
  constructor(private readonly service: HealthDeepService) {}

  @Public()
  @Get('deep')
  @ZodSerializerDto(DeepHealthResponseDto)
  async deep(
    @Res({ passthrough: true }) res: Response,
  ): Promise<DeepHealthResponse> {
    const result = await this.service.check();
    if (result.status === 'degraded') {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return result;
  }
}
