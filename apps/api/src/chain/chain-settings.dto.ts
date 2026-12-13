import {
  chainSettingsResponseSchema,
  chainSettingsUpdateRequestSchema,
  uploadTargetResponseSchema,
  uploadUrlRequestSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';

export class ChainSettingsResponseDto extends createZodDto(
  chainSettingsResponseSchema,
) {}

export class ChainSettingsUpdateDto extends createZodDto(
  chainSettingsUpdateRequestSchema,
) {}

export class LogoUploadUrlDto extends createZodDto(uploadUrlRequestSchema) {}

export class LogoUploadTargetDto extends createZodDto(
  uploadTargetResponseSchema,
) {}
