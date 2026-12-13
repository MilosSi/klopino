import type {
  PresignedPost,
  PresignedUrl,
  StorageProvider,
} from '../storage.types';

interface StoredObject {
  bytes: Buffer;
  contentType?: string;
}

/**
 * Dev/test provider: a no-network, in-memory object store. In-process tests
 * seed an "uploaded" object with put(); out-of-process clients (Playwright,
 * dev apps) POST the same multipart form a real store would take to `postUrl`
 * (served by MockStorageController), which lands in put() too. Manually
 * constructed by the module factory (plain TTL number), so it is not a Nest
 * @Injectable.
 */
export class MockStorageProvider implements StorageProvider {
  private readonly objects = new Map<string, StoredObject>();

  constructor(
    private readonly ttlSeconds: number,
    /** Absolute ingest URL for presignPost; unset = in-process put() only. */
    private readonly postUrl?: string,
  ) {}

  async presignPost(
    key: string,
    contentType: string,
    _maxBytes?: number,
  ): Promise<PresignedPost> {
    return {
      url: this.postUrl ?? 'https://mock-storage.local/post',
      fields: { key, 'Content-Type': contentType },
    };
  }

  async presignDownload(key: string): Promise<PresignedUrl> {
    return {
      url: `https://mock-storage.local/${key}?op=get`,
      expiresAt: new Date(Date.now() + this.ttlSeconds * 1000),
    };
  }

  async head(
    key: string,
  ): Promise<{ contentLength: number; contentType?: string } | null> {
    const o = this.objects.get(key);
    return o
      ? { contentLength: o.bytes.length, contentType: o.contentType }
      : null;
  }

  async readHeadBytes(key: string, n: number): Promise<Buffer> {
    const o = this.objects.get(key);
    return o ? o.bytes.subarray(0, n) : Buffer.alloc(0);
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  /** Test/dev seam: simulate a finished client upload. */
  put(key: string, bytes: Buffer, contentType?: string): void {
    this.objects.set(key, { bytes, contentType });
  }
}
