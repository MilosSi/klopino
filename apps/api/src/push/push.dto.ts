import {
  buyerNotificationSchema,
  pushTokenRegisterRequestSchema,
  pushTokenUnregisterRequestSchema,
  venueFollowResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class NotificationListDto extends createZodDto(
  z.array(buyerNotificationSchema),
) {}

export class PushTokenRegisterDto extends createZodDto(
  pushTokenRegisterRequestSchema,
) {}
export class PushTokenUnregisterDto extends createZodDto(
  pushTokenUnregisterRequestSchema,
) {}
export class VenueFollowListDto extends createZodDto(
  z.array(venueFollowResponseSchema),
) {}
