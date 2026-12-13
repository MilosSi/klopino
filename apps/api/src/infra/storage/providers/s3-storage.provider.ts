import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  createPresignedPost,
  type PresignedPostOptions,
} from '@aws-sdk/s3-presigned-post';
import type {
  PresignedPost,
  PresignedUrl,
  StorageProvider,
} from '../storage.types';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** MinIO/DO Spaces: true. Real AWS S3: false. */
  forcePathStyle: boolean;
  presignTtlSeconds: number;
}

/**
 * S3-compatible provider: MinIO locally, DigitalOcean Spaces on prod (same API).
 * Uploads use presigned POST (so the store enforces the size range at the edge);
 * downloads use presigned GET; verify reads object metadata + the header bytes.
 */
export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;

  constructor(private readonly config: S3StorageConfig) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: config.forcePathStyle,
    });
  }

  async presignPost(
    key: string,
    contentType: string,
    maxBytes?: number,
  ): Promise<PresignedPost> {
    const Conditions: PresignedPostOptions['Conditions'] = [
      ['eq', '$Content-Type', contentType],
    ];
    if (maxBytes !== undefined) {
      Conditions.push(['content-length-range', 1, maxBytes]);
    }
    const { url, fields } = await createPresignedPost(this.client, {
      Bucket: this.config.bucket,
      Key: key,
      Conditions,
      Fields: { 'Content-Type': contentType },
      Expires: this.config.presignTtlSeconds,
    });
    return { url, fields };
  }

  async presignDownload(key: string): Promise<PresignedUrl> {
    const ttl = this.config.presignTtlSeconds;
    const url = await getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.config.bucket, Key: key }),
      { expiresIn: ttl },
    );
    return { url, expiresAt: new Date(Date.now() + ttl * 1000) };
  }

  async head(
    key: string,
  ): Promise<{ contentLength: number; contentType?: string } | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }),
      );
      return {
        contentLength: res.ContentLength ?? 0,
        contentType: res.ContentType,
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async readHeadBytes(key: string, n: number): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Range: `bytes=0-${n - 1}`,
      }),
    );
    const body = res.Body as
      | { transformToByteArray(): Promise<Uint8Array> }
      | undefined;
    if (!body) return Buffer.alloc(0);
    return Buffer.from(await body.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }),
    );
  }
}

/** S3 signals a missing object with a 404 (or a NotFound/NoSuchKey name). */
function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.$metadata?.httpStatusCode === 404 ||
    e.name === 'NotFound' ||
    e.name === 'NoSuchKey'
  );
}
