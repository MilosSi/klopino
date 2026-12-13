import { Inject, Injectable } from '@nestjs/common';
import { disableTypes, imageSize } from 'image-size';
import { PinoLogger } from 'nestjs-pino';
import { uuidv7 } from 'uuidv7';
import {
  assertContentType,
  assertDimensions,
  assertSize,
} from './upload-constraints';
import {
  STORAGE_PROVIDER,
  StorageError,
  type PresignedUrl,
  type StorageProvider,
  type UploadConstraints,
} from './storage.types';
import { safeError } from '../safe-error';

/** The file being uploaded — its declared type + extension (for the key). */
export interface UploadFile {
  contentType: string;
  ext: string;
}

export interface UploadTarget {
  /** Where the client POSTs the multipart form. */
  url: string;
  /** Hidden form fields the client must include (signature, policy, key). */
  fields: Record<string, string>;
  /** The opaque object key the consumer persists after verifyUpload passes. */
  key: string;
  /** Echoed back so the client can pre-filter before uploading. */
  constraints: UploadConstraints;
}

export interface VerifiedUpload {
  contentType?: string;
  bytes: number;
  width?: number;
  height?: number;
}

/**
 * image-size <=2.0.2 has unpatched infinite-loop DoS bugs in its ICNS, JXL and
 * HEIF parsers (GHSA-w3rx-r6r6-pgpr, GHSA-5p2g-fcmc-qvqq); no fixed release
 * exists yet. We never accept those formats (see SNIFF_MIME), so the parsers
 * are switched off — such a file reads as "not an image". Drop this (and the
 * audit ignore in pnpm-workspace.yaml) once image-size >=2.0.3 ships.
 */
disableTypes(['icns', 'jxl', 'jxl-stream', 'heif']);

/** Header bytes are enough for image-size to read dimensions. */
const IMAGE_HEADER_BYTES = 64 * 1024;

/** A namespacing owner segment — a UUID buyerId; nothing path-traversal-y. */
const OWNER_PATTERN = /^[A-Za-z0-9-]+$/;

/** image-size `type` → canonical MIME, to cross-check the sniffed format. */
const SNIFF_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tiff: 'image/tiff',
};

/**
 * Generic, validated object storage. The caller passes per-call constraints
 * (all optional); storage hardcodes none and works with any file type. Uploads
 * use presigned POST so the store caps size at the edge; createUploadTarget
 * validates the type up front, verifyUpload re-checks size/type and (only when
 * asked) image dimensions, deleting a bad object so no orphan is left behind.
 * The facade owns latency logging and never logs the signed URL/fields.
 */
@Injectable()
export class StorageService {
  constructor(
    @Inject(STORAGE_PROVIDER) private readonly provider: StorageProvider,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(StorageService.name);
  }

  async createUploadTarget(
    file: UploadFile,
    constraints: UploadConstraints = {},
    owner?: string,
  ): Promise<UploadTarget> {
    assertContentType(file.contentType, constraints.allowedContentTypes);
    const requiredPrefix = ownedPrefix(constraints.prefix, owner);
    const key = `${requiredPrefix}${uuidv7()}.${normalizeExt(file.ext)}`;
    const startedAt = Date.now();
    try {
      const post = await this.provider.presignPost(
        key,
        file.contentType,
        constraints.maxBytes,
      );
      this.logger.info(
        { op: 'createUploadTarget', key, latencyMs: Date.now() - startedAt },
        'upload target issued',
      );
      return { url: post.url, fields: post.fields, key, constraints };
    } catch (cause) {
      if (cause instanceof StorageError) throw cause;
      this.logger.error({ op: 'createUploadTarget', key }, 'presign failed');
      throw new StorageError('PRESIGN_FAILED', { cause });
    }
  }

  /**
   * Validate a finished upload against the same constraints, deleting the object
   * on any failure. Call this BEFORE persisting the key (inline in the consumer).
   */
  async verifyUpload(
    key: string,
    constraints: UploadConstraints = {},
    owner?: string,
  ): Promise<VerifiedUpload> {
    // STRUCTURAL GUARD: the key MUST be inside the caller's own
    // namespace. This runs BEFORE head/delete — we must never head, read, or
    // delete an object outside our prefix (a foreign object stays untouched).
    const requiredPrefix = ownedPrefix(constraints.prefix, owner);
    if (!key.startsWith(requiredPrefix)) {
      throw new StorageError('KEY_NOT_ALLOWED');
    }

    const meta = await this.provider.head(key);
    if (!meta) throw new StorageError('OBJECT_MISSING');

    let width: number | undefined;
    let height: number | undefined;
    try {
      // A zero-byte object slips past the size cap — reject it explicitly.
      if (meta.contentLength <= 0) throw new StorageError('FILE_EMPTY');
      assertSize(meta.contentLength, constraints.maxBytes);
      assertContentType(meta.contentType, constraints.allowedContentTypes);
      if (constraints.dimensions) {
        const header = await this.provider.readHeadBytes(
          key,
          IMAGE_HEADER_BYTES,
        );
        const sized = readImageSize(header);
        ({ width, height } = sized);
        // Trust the sniffed magic-byte format, not the stored Content-Type
        // (which the client set). Cross-check it against the allowlist.
        assertSniffedFormat(sized.type, constraints.allowedContentTypes);
        assertDimensions(width, height, constraints.dimensions);
      }
    } catch (error) {
      // Safe to delete: the prefix guard above proved the key is ours.
      await this.provider.delete(key);
      throw error;
    }

    this.logger.info(
      { op: 'verifyUpload', key, bytes: meta.contentLength },
      'upload verified',
    );
    return {
      contentType: meta.contentType,
      bytes: meta.contentLength,
      width,
      height,
    };
  }

  /**
   * Delete an object inside the caller's own namespace (avatar replacement,
   * account removal — "no orphans"). Same structural guard as verifyUpload:
   * a key outside `${prefix}/${owner}/` is refused before any provider call.
   * Idempotent — deleting a missing object succeeds.
   */
  async deleteObject(
    key: string,
    constraints: UploadConstraints = {},
    owner?: string,
  ): Promise<void> {
    const requiredPrefix = ownedPrefix(constraints.prefix, owner);
    if (!key.startsWith(requiredPrefix)) {
      throw new StorageError('KEY_NOT_ALLOWED');
    }
    await this.provider.delete(key);
    this.logger.info({ op: 'deleteObject', key }, 'storage object deleted');
  }

  /**
   * Cheapest end-to-end probe for /health/deep — a HEAD on a fixed key.
   * A missing object is a HEALTHY store (head returns null); only a transport/
   * auth failure counts as unhealthy. Never throws.
   */
  async isHealthy(): Promise<boolean> {
    try {
      await this.provider.head('health/probe');
      return true;
    } catch (error) {
      this.logger.error(
        { op: 'healthProbe', error: safeError(error) },
        'storage health probe failed',
      );
      return false;
    }
  }

  async getDownloadUrl(key: string): Promise<PresignedUrl> {
    const startedAt = Date.now();
    try {
      const target = await this.provider.presignDownload(key);
      this.logger.info(
        { op: 'presignDownload', key, latencyMs: Date.now() - startedAt },
        'storage presign issued',
      );
      return target;
    } catch (cause) {
      this.logger.error(
        { op: 'presignDownload', key },
        'storage presign failed',
      );
      throw new StorageError('PRESIGN_FAILED', { cause });
    }
  }
}

/**
 * Compute the required key prefix for a caller, ending in a slash. With an
 * `owner` the namespace is `${prefix}/${owner}/`; without it `${prefix}/`. The
 * owner is validated here (a UUID buyerId), so a malformed/traversal segment is
 * rejected before it can ever reach a provider call.
 */
function ownedPrefix(prefix: string | undefined, owner?: string): string {
  const base = prefix ?? 'uploads';
  if (owner === undefined) return `${base}/`;
  if (!OWNER_PATTERN.test(owner)) throw new StorageError('INVALID_OWNER');
  return `${base}/${owner}/`;
}

/** Read width/height + sniffed type from the header; a non-image → NOT_AN_IMAGE. */
function readImageSize(buffer: Buffer): {
  width: number;
  height: number;
  type?: string;
} {
  try {
    const { width, height, type } = imageSize(buffer);
    if (!width || !height) throw new Error('no dimensions');
    return { width, height, type };
  } catch (cause) {
    throw new StorageError('NOT_AN_IMAGE', { cause });
  }
}

/**
 * Defense in depth: the sniffed magic-byte format must be in the allowlist.
 * This catches a real image whose declared Content-Type lies (the head value is
 * client-controlled). No allowlist = no check.
 */
function assertSniffedFormat(
  sniffedType: string | undefined,
  allowed: string[] | undefined,
): void {
  if (!allowed) return;
  const mime = sniffedType ? SNIFF_MIME[sniffedType] : undefined;
  if (!mime || !allowed.includes(mime)) {
    throw new StorageError('CONTENT_TYPE_NOT_ALLOWED');
  }
}

/** Lowercase + strip a leading dot and any non-alphanumeric noise. */
function normalizeExt(ext: string): string {
  return ext.toLowerCase().replace(/[^a-z0-9]/g, '');
}
