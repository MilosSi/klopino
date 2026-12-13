import type { UploadTargetResponse } from '@so/contracts';
import { ApiError, apiFetch } from './api-client';
import { fitAvatarSize } from './avatar-scale';

/** ~2 MB server cap with headroom — a photographic PNG can blow past it. */
const IMAGE_MAX_BYTES = 1_900_000;

/**
 * Downscale in the browser BEFORE upload so a 4000px phone photo just works:
 * long side fitted to 1024 (see fitAvatarSize), PNG kept for transparency
 * unless it lands oversized (then JPEG). Environments without canvas/bitmap
 * (tests, ancient browsers) pass the original through — the server limits
 * still stand as the backstop.
 */
async function downscaleImage(
  file: File,
): Promise<{ blob: Blob; contentType: string; ext: string }> {
  const dot = file.name.lastIndexOf('.');
  const fallback = {
    blob: file as Blob,
    contentType: file.type,
    ext: dot >= 0 ? file.name.slice(dot + 1) : 'jpg',
  };
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return fallback;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const target = fitAvatarSize(bitmap.width, bitmap.height);
    if (target.width === bitmap.width && target.height === bitmap.height) {
      bitmap.close();
      return fallback;
    }
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return fallback;
    }
    context.drawImage(bitmap, 0, 0, target.width, target.height);
    bitmap.close();
    const encode = (type: string, quality?: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (file.type === 'image/png') {
      const png = await encode('image/png');
      if (png && png.size <= IMAGE_MAX_BYTES) {
        return { blob: png, contentType: 'image/png', ext: 'png' };
      }
    }
    const jpeg = await encode('image/jpeg', 0.85);
    if (jpeg) return { blob: jpeg, contentType: 'image/jpeg', ext: 'jpg' };
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Generic image upload against a presign endpoint: downscale, ask the API for
 * a presigned POST target (authority checked there), push straight to
 * storage, hand back the key for the confirming PATCH.
 */
export async function uploadImageVia(endpointPath: string, file: File): Promise<string> {
  const { blob, contentType, ext } = await downscaleImage(file);
  const target = await apiFetch<UploadTargetResponse>(endpointPath, {
    method: 'POST',
    body: { contentType, ext },
  });
  const form = new FormData();
  for (const [field, value] of Object.entries(target.fields)) form.append(field, value);
  form.append('file', blob, `image.${ext}`);
  let response: Response;
  try {
    response = await fetch(target.url, { method: 'POST', body: form });
  } catch {
    // Network/CORS failures reach the user as the upload message, not "unknown".
    throw new ApiError('UPLOAD_FAILED', 0);
  }
  if (!response.ok) throw new ApiError('UPLOAD_FAILED', response.status);
  return target.key;
}
