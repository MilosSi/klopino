import type { UploadConstraints } from '../infra/storage/storage.types';

/**
 * Staff profile photo. Small and square-ish by usage (rendered
 * as a 34–38px rounded square), so the cap is far below the dispute-photo one:
 * 2 MB, 200×200 minimum (crisp on retina), 4096 maximum. The owner segment of
 * the key namespace is the TARGET user id — the storage layer refuses any key
 * outside `avatars/<userId>/`.
 */
export const AVATAR_CONSTRAINTS: UploadConstraints = {
  prefix: 'avatars',
  allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxBytes: 2_000_000,
  dimensions: { minW: 200, minH: 200, maxW: 4096, maxH: 4096 },
};
