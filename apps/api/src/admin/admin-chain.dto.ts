import {
  adminChainDetailSchema,
  adminChainListQuerySchema,
  adminChainListResponseSchema,
  adminChainLogoResponseSchema,
  adminChainLogoUpdateRequestSchema,
  adminChainUpdateRequestSchema,
  chainCreateRequestSchema,
  chainPricingSchema,
  chainPricingUpdateRequestSchema,
  chainResponseSchema,
  chainTerminateRequestSchema,
  chainTrialUpdateRequestSchema,
  uploadTargetResponseSchema,
  uploadUrlRequestSchema,
  userResponseSchema,
} from '@so/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ChainCreateDto extends createZodDto(chainCreateRequestSchema) {}

// Onboarding response: the new chain + its first CHAIN_OWNER, through the
// whitelisted userResponseSchema.
export const onboardingResponseSchema = z.object({
  chain: chainResponseSchema,
  owner: userResponseSchema,
});

export class OnboardingResponseDto extends createZodDto(
  onboardingResponseSchema,
) {}

// Lanci list/detail + pricing + terminate.
export class AdminChainListQueryDto extends createZodDto(
  adminChainListQuerySchema,
) {}
export class AdminChainListDto extends createZodDto(
  adminChainListResponseSchema,
) {}
export class AdminChainDetailDto extends createZodDto(adminChainDetailSchema) {}
// Admin edits a chain's identity + contact + billing fields.
export class AdminChainUpdateDto extends createZodDto(
  adminChainUpdateRequestSchema,
) {}
export class ChainPricingUpdateDto extends createZodDto(
  chainPricingUpdateRequestSchema,
) {}
export class ChainPricingDto extends createZodDto(chainPricingSchema) {}
export class ChainTerminateDto extends createZodDto(
  chainTerminateRequestSchema,
) {}
// Per-chain trial config (days + start mode + fixed date + bulk apply).
export class ChainTrialUpdateDto extends createZodDto(
  chainTrialUpdateRequestSchema,
) {}

// Admin chain logo (mirrors the owner-side machinery).
export class AdminLogoUploadUrlDto extends createZodDto(
  uploadUrlRequestSchema,
) {}
export class AdminLogoUploadTargetDto extends createZodDto(
  uploadTargetResponseSchema,
) {}
export class AdminChainLogoUpdateDto extends createZodDto(
  adminChainLogoUpdateRequestSchema,
) {}
export class AdminChainLogoDto extends createZodDto(
  adminChainLogoResponseSchema,
) {}
