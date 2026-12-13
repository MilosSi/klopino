import {
  adminStaffCreateRequestSchema,
  adminStaffItemSchema,
  adminStaffListQuerySchema,
  adminStaffListResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

// „Zaposleni": the platform team. The item/list schemas are the
// explicit whitelist (no passwordHash, no raw passwordSetAt — only the derived
// invitePending bool), so nothing can leak by adding a users column.
export class AdminStaffCreateDto extends createZodDto(
  adminStaffCreateRequestSchema,
) {}
export class AdminStaffListQueryDto extends createZodDto(
  adminStaffListQuerySchema,
) {}
export class AdminStaffItemDto extends createZodDto(adminStaffItemSchema) {}
export class AdminStaffListDto extends createZodDto(
  adminStaffListResponseSchema,
) {}
