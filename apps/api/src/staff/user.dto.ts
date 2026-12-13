import {
  selfProfileUpdateRequestSchema,
  staffListItemSchema,
  staffMeResponseSchema,
  staffUpdateRequestSchema,
  uploadTargetResponseSchema,
  uploadUrlRequestSchema,
  userCreateRequestSchema,
  userResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class UserCreateDto extends createZodDto(userCreateRequestSchema) {}

// Response shape is the whitelisted userResponseSchema.
export class UserResponseDto extends createZodDto(userResponseSchema) {}

export class StaffMeResponseDto extends createZodDto(staffMeResponseSchema) {}

// Staff list: explicit whitelist per item — an array DTO, since a
// single-object serializer 500s on an array.
export class StaffListDto extends createZodDto(z.array(staffListItemSchema)) {}

export class StaffListItemDto extends createZodDto(staffListItemSchema) {}

export class StaffUpdateDto extends createZodDto(staffUpdateRequestSchema) {}

// Self-update (PATCH /users/me): name + photo only — venueIds is not a field,
// so a worker can never express a self-grant.
export class SelfProfileUpdateDto extends createZodDto(
  selfProfileUpdateRequestSchema,
) {}

// Avatar upload (presigned POST): the generic upload contracts, staff-scoped.
export class AvatarUploadUrlDto extends createZodDto(uploadUrlRequestSchema) {}

export class AvatarUploadTargetDto extends createZodDto(
  uploadTargetResponseSchema,
) {}
