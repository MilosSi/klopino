import { adminMetricsResponseSchema } from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class AdminMetricsDto extends createZodDto(adminMetricsResponseSchema) {}
