import { StorageError, type ImageDimensionRule } from './storage.types';

/** Reject a content-type that isn't in the allowlist (no allowlist = anything). */
export function assertContentType(
  contentType: string | undefined,
  allowed: string[] | undefined,
): void {
  if (!allowed) return;
  if (!contentType || !allowed.includes(contentType)) {
    throw new StorageError('CONTENT_TYPE_NOT_ALLOWED');
  }
}

/** Reject a payload over the cap (no cap = any size). */
export function assertSize(bytes: number, maxBytes: number | undefined): void {
  if (maxBytes === undefined) return;
  if (bytes > maxBytes) throw new StorageError('FILE_TOO_LARGE');
}

/** Reject image dimensions outside the rule (no rule = no check). */
export function assertDimensions(
  width: number,
  height: number,
  rule: ImageDimensionRule | undefined,
): void {
  if (!rule) return;
  const fail = (): never => {
    throw new StorageError('DIMENSIONS_INVALID');
  };
  if (rule.minW !== undefined && width < rule.minW) fail();
  if (rule.minH !== undefined && height < rule.minH) fail();
  if (rule.maxW !== undefined && width > rule.maxW) fail();
  if (rule.maxH !== undefined && height > rule.maxH) fail();
  if (rule.aspect && height > 0) {
    const ratio = width / height;
    if (Math.abs(ratio - rule.aspect.ratio) > rule.aspect.tolerance) fail();
  }
}
