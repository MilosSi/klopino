/** DI token for the swappable storage backend (mock | s3). */
export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

/** A short-lived signed URL; the `url` carries an auth token and is never logged. */
export interface PresignedUrl {
  url: string;
  expiresAt: Date;
}

/** A presigned POST form: the client posts `fields` + the file to `url`. */
export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
}

/** Optional image rules — applied only when a caller passes `dimensions`. */
export interface ImageDimensionRule {
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  /** Allowed width/height ratio within ±tolerance (e.g. 1 ± 0.2 ≈ square). */
  aspect?: { ratio: number; tolerance: number };
}

/**
 * Per-call upload rules — every field optional. Omit a field → that check is
 * not applied. Callers (not storage) own these values; storage hardcodes none.
 */
export interface UploadConstraints {
  /** Key folder prefix, e.g. 'venue-logos'. Default 'uploads'. */
  prefix?: string;
  /** Exact MIME allowlist. Omit = any type. */
  allowedContentTypes?: string[];
  /** Hard cap, enforced at the store via the POST content-length-range. */
  maxBytes?: number;
  /** When present (and only then), the upload is checked as an image. */
  dimensions?: ImageDimensionRule;
}

/**
 * Pure transport for object storage. Concrete providers (mock, s3) implement
 * this; the env-selected one is bound to STORAGE_PROVIDER. Consumers go through
 * StorageService, never this directly. `head` returns null for a missing object.
 */
export interface StorageProvider {
  presignPost(
    key: string,
    contentType: string,
    maxBytes?: number,
  ): Promise<PresignedPost>;
  presignDownload(key: string): Promise<PresignedUrl>;
  head(
    key: string,
  ): Promise<{ contentLength: number; contentType?: string } | null>;
  readHeadBytes(key: string, n: number): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export type StorageErrorReason =
  | 'CONTENT_TYPE_NOT_ALLOWED'
  | 'FILE_TOO_LARGE'
  | 'FILE_EMPTY'
  | 'DIMENSIONS_INVALID'
  | 'NOT_AN_IMAGE'
  | 'OBJECT_MISSING'
  | 'KEY_NOT_ALLOWED'
  | 'INVALID_OWNER'
  | 'PRESIGN_FAILED';

/** Typed failure so a consumer maps it to a stable code (no provider leak). */
export class StorageError extends Error {
  readonly code: string;
  constructor(
    readonly reason: StorageErrorReason,
    options?: { cause?: unknown },
  ) {
    super(`Storage failure: ${reason}`, options);
    this.name = 'StorageError';
    this.code = `STORAGE_${reason}`;
  }
}
