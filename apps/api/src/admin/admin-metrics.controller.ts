import { Controller, Get } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { Roles } from '../auth/principal';
import { AdminMetricsDto } from './admin-metrics.dto';
import { AdminMetricsService } from './admin-metrics.service';

@Controller()
export class AdminMetricsController {
  constructor(private readonly metricsSvc: AdminMetricsService) {}

  @Get('admin/metrics')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminMetricsDto)
  metrics() {
    return this.metricsSvc.metrics();
  }
}
