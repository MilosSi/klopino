import {
  chainPerformanceQuerySchema,
  chainPerformanceResponseSchema,
  venuePerformanceTrendResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class ChainPerformanceQueryDto extends createZodDto(
  chainPerformanceQuerySchema,
) {}
export class ChainPerformanceResponseDto extends createZodDto(
  chainPerformanceResponseSchema,
) {}
export class VenuePerformanceTrendResponseDto extends createZodDto(
  venuePerformanceTrendResponseSchema,
) {}
