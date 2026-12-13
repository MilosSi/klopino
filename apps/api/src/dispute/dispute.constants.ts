import type { UploadConstraints } from '../infra/storage/storage.types';

/** Dispute photos: receipt (QR visible) or bag. Images only; min-dim doubles as a sniff. */
export const DISPUTE_PHOTO_CONSTRAINTS: UploadConstraints = {
  prefix: 'disputes',
  allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxBytes: 25_000_000,
  // maxW/maxH cap the pixel dimensions so a tiny file cannot decompress into a
  // memory bomb; minW/minH double as a real-image sniff.
  dimensions: { minW: 200, minH: 200, maxW: 8000, maxH: 8000 },
};
