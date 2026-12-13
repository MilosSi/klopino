import type { PinoLogger } from 'nestjs-pino';
import type { StorageService } from '../infra/storage/storage.service';
import type { UploadConstraints } from '../infra/storage/storage.types';
import { safeError } from '../infra/safe-error';

/**
 * Chain logo. Same regime as
 * staff avatars, slightly looser minimum (small square marks are legitimate
 * logos). The key namespace owner is the CHAIN id — a key outside
 * `chain-logos/<chainId>/` is refused. Shared by the owner-side settings
 * surface AND the admin surface, so the constraints and the object-lifecycle
 * helpers exist in exactly one place.
 */
export const CHAIN_LOGO_CONSTRAINTS: UploadConstraints = {
  prefix: 'chain-logos',
  allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxBytes: 2_000_000,
  dimensions: { minW: 128, minH: 128, maxW: 4096, maxH: 4096 },
};

/**
 * Presign a short-lived GET for the stored logo key — or null when there is no
 * logo OR the presign degrades (same degrade semantics as photos: the page
 * renders without a logo, loudly logged, never a 500).
 */
export async function presignChainLogo(
  storage: StorageService,
  logger: PinoLogger,
  logoKey: string | null,
  chainId: string,
): Promise<string | null> {
  if (!logoKey) return null;
  try {
    return (await storage.getDownloadUrl(logoKey)).url;
  } catch (error) {
    logger.error(
      { op: 'logoPresign', chainId, error: safeError(error) },
      'logo presign failed — rendering without a logo',
    );
    return null;
  }
}

/** Best-effort object cleanup AFTER a committed DB change — loud, never fatal. */
export async function deleteChainLogoObject(
  storage: StorageService,
  logger: PinoLogger,
  key: string,
  chainId: string,
): Promise<void> {
  try {
    await storage.deleteObject(key, CHAIN_LOGO_CONSTRAINTS, chainId);
  } catch (error) {
    logger.error(
      { op: 'logoCleanup', key, error: safeError(error) },
      'logo object cleanup failed — orphan left in storage',
    );
  }
}
