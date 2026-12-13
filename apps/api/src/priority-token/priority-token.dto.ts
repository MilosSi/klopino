import {
  priorityTokenResponseSchema,
  priorityTokenTargetRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class PriorityTokenListDto extends createZodDto(
  z.array(priorityTokenResponseSchema),
) {}
export class PriorityTokenTargetDto extends createZodDto(
  priorityTokenTargetRequestSchema,
) {}
