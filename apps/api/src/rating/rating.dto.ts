import { ratingCreateRequestSchema, ratingResponseSchema } from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class RatingCreateDto extends createZodDto(ratingCreateRequestSchema) {}
export class RatingDto extends createZodDto(ratingResponseSchema) {}
