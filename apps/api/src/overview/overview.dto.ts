import { overviewQuerySchema, overviewResponseSchema } from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class OverviewQueryDto extends createZodDto(overviewQuerySchema) {}
export class OverviewResponseDto extends createZodDto(overviewResponseSchema) {}
