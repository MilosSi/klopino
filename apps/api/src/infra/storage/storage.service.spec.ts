import { PinoLogger } from 'nestjs-pino';
import { StorageService } from './storage.service';
import {
  type PresignedPost,
  type PresignedUrl,
  type StorageProvider,
} from './storage.types';

/** In-memory provider: tests seed bytes via put() to simulate a finished upload. */
class FakeProvider implements StorageProvider {
  objects = new Map<string, { bytes: Buffer; contentType?: string }>();
  posts: Array<{ key: string; contentType: string; maxBytes?: number }> = [];
  deleted: string[] = [];

  async presignPost(
    key: string,
    contentType: string,
    maxBytes?: number,
  ): Promise<PresignedPost> {
    this.posts.push({ key, contentType, maxBytes });
    return { url: 'http://store/post', fields: { key, sig: 'secret-sig' } };
  }
  async presignDownload(key: string): Promise<PresignedUrl> {
    return { url: `http://store/${key}?sig=secret`, expiresAt: new Date(1) };
  }
  async head(key: string) {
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
    this.deleted.push(key);
    this.objects.delete(key);
  }
  put(key: string, bytes: Buffer, contentType?: string): void {
    this.objects.set(key, { bytes, contentType });
  }
}

/** Minimal valid PNG header (image-size reads w/h from IHDR; no pixels needed). */
function pngHeader(width: number, height: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8;
  ihdr[17] = 6;
  return Buffer.concat([sig, ihdr]);
}

interface LogCall {
  payload: Record<string, unknown>;
  message: string;
}
function recordingLogger(): {
  logger: PinoLogger;
  infos: LogCall[];
  errors: LogCall[];
} {
  const infos: LogCall[] = [];
  const errors: LogCall[] = [];
  const logger = {
    setContext: () => undefined,
    info: (payload: Record<string, unknown>, message: string) =>
      infos.push({ payload, message }),
    error: (payload: Record<string, unknown>, message: string) =>
      errors.push({ payload, message }),
  } as unknown as PinoLogger;
  return { logger, infos, errors };
}

describe('StorageService.createUploadTarget', () => {
  it('builds a non-enumerable key under the prefix and echoes constraints', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);

    const target = await svc.createUploadTarget(
      { contentType: 'image/png', ext: 'png' },
      { prefix: 'venue-logos', maxBytes: 1000 },
    );

    expect(target.key).toMatch(/^venue-logos\/[0-9a-f-]{36}\.png$/);
    expect(target.url).toBe('http://store/post');
    expect(target.constraints).toEqual({
      prefix: 'venue-logos',
      maxBytes: 1000,
    });
    expect(provider.posts).toEqual([
      { key: target.key, contentType: 'image/png', maxBytes: 1000 },
    ]);
  });

  it("defaults the prefix to 'uploads'", async () => {
    const svc = new StorageService(
      new FakeProvider(),
      recordingLogger().logger,
    );
    const target = await svc.createUploadTarget({
      contentType: 'application/pdf',
      ext: 'pdf',
    });
    expect(target.key).toMatch(/^uploads\//);
  });

  it('namespaces the key under prefix/owner when an owner is given', async () => {
    const svc = new StorageService(
      new FakeProvider(),
      recordingLogger().logger,
    );
    const owner = '0190a0c0-0000-7000-8000-000000000abc';
    const target = await svc.createUploadTarget(
      { contentType: 'image/png', ext: 'png' },
      { prefix: 'disputes' },
      owner,
    );
    expect(target.key).toMatch(
      new RegExp(`^disputes/${owner}/[0-9a-f-]{36}\\.png$`),
    );
  });

  it('rejects a malformed owner before presigning', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.createUploadTarget(
        { contentType: 'image/png', ext: 'png' },
        { prefix: 'disputes' },
        'a/b../evil',
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_INVALID_OWNER' });
    expect(provider.posts).toHaveLength(0);
  });

  it('rejects a disallowed content-type before presigning', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.createUploadTarget(
        { contentType: 'image/gif', ext: 'gif' },
        { allowedContentTypes: ['image/png'] },
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_CONTENT_TYPE_NOT_ALLOWED' });
    expect(provider.posts).toHaveLength(0);
  });

  it('never logs the signed POST fields', async () => {
    const { logger, infos } = recordingLogger();
    const svc = new StorageService(new FakeProvider(), logger);
    await svc.createUploadTarget({ contentType: 'image/png', ext: 'png' });
    expect(infos).toHaveLength(1);
    expect(JSON.stringify(infos)).not.toContain('secret-sig');
  });
});

describe('StorageService.verifyUpload', () => {
  // Within the default 'uploads/' prefix so the per-test constraints (which omit
  // prefix) pass the structural prefix guard and exercise size/type/dimensions.
  const KEY = 'uploads/x.png';

  it('throws OBJECT_MISSING when nothing was uploaded', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(svc.verifyUpload(KEY, {})).rejects.toMatchObject({
      code: 'STORAGE_OBJECT_MISSING',
    });
    expect(provider.deleted).toHaveLength(0);
  });

  it('rejects + deletes an oversize object', async () => {
    const provider = new FakeProvider();
    provider.put(KEY, Buffer.alloc(2000), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(KEY, { maxBytes: 1000 }),
    ).rejects.toMatchObject({
      code: 'STORAGE_FILE_TOO_LARGE',
    });
    expect(provider.deleted).toEqual([KEY]);
  });

  it('rejects + deletes a disallowed content-type', async () => {
    const provider = new FakeProvider();
    provider.put(KEY, Buffer.alloc(10), 'image/gif');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(KEY, { allowedContentTypes: ['image/png'] }),
    ).rejects.toMatchObject({ code: 'STORAGE_CONTENT_TYPE_NOT_ALLOWED' });
    expect(provider.deleted).toEqual([KEY]);
  });

  it('rejects + deletes a non-image when dimensions are required', async () => {
    const provider = new FakeProvider();
    provider.put(KEY, Buffer.from('not an image at all'), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(KEY, { dimensions: { minW: 1 } }),
    ).rejects.toMatchObject({ code: 'STORAGE_NOT_AN_IMAGE' });
    expect(provider.deleted).toEqual([KEY]);
  });

  it('rejects an ICNS/JXL/HEIF file even though image-size could parse it (GHSA-w3rx-r6r6-pgpr, GHSA-5p2g-fcmc-qvqq)', async () => {
    // A minimal, well-formed ICNS: magic + file length, one 'ic07' (128x128) entry.
    // The ICNS/JXL/HEIF parsers have unpatched infinite-loop DoS bugs; we never
    // accept those formats, so the parsers are disabled and the file must read
    // as "not an image" — not as a 128x128 picture.
    const icns = Buffer.alloc(16);
    icns.write('icns', 0, 'latin1');
    icns.writeUInt32BE(16, 4);
    icns.write('ic07', 8, 'latin1');
    icns.writeUInt32BE(8, 12);
    const provider = new FakeProvider();
    provider.put(KEY, icns, 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(KEY, { dimensions: { minW: 1 } }),
    ).rejects.toMatchObject({ code: 'STORAGE_NOT_AN_IMAGE' });
    expect(provider.deleted).toEqual([KEY]);
  });

  it('rejects + deletes an image below the min dimensions', async () => {
    const provider = new FakeProvider();
    provider.put(KEY, pngHeader(100, 100), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(KEY, { dimensions: { minW: 200, minH: 200 } }),
    ).rejects.toMatchObject({ code: 'STORAGE_DIMENSIONS_INVALID' });
    expect(provider.deleted).toEqual([KEY]);
  });

  it('accepts a valid image within the rules and returns its metadata', async () => {
    const provider = new FakeProvider();
    provider.put(KEY, pngHeader(300, 300), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);

    const meta = await svc.verifyUpload(KEY, {
      allowedContentTypes: ['image/png'],
      maxBytes: 10_000,
      dimensions: { minW: 200, minH: 200, maxW: 2000, maxH: 2000 },
    });

    expect(meta).toMatchObject({
      contentType: 'image/png',
      width: 300,
      height: 300,
    });
    expect(provider.deleted).toHaveLength(0);
  });

  it('rejects a key OUTSIDE the prefix WITHOUT deleting it (never touch a foreign object)', async () => {
    const provider = new FakeProvider();
    // A foreign object lives outside the constraints prefix.
    provider.put('venue-logos/foreign.png', pngHeader(300, 300), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload('venue-logos/foreign.png', { prefix: 'disputes' }),
    ).rejects.toMatchObject({ code: 'STORAGE_KEY_NOT_ALLOWED' });
    // The forbidden key must NOT be deleted — this is the delete-primitive.
    expect(provider.deleted).toHaveLength(0);
    expect(await provider.head('venue-logos/foreign.png')).not.toBeNull();
  });

  it('rejects a key in the right prefix but under a different owner WITHOUT deleting', async () => {
    const provider = new FakeProvider();
    provider.put('disputes/owner-b/x.png', pngHeader(300, 300), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(
        'disputes/owner-b/x.png',
        { prefix: 'disputes' },
        'owner-a',
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_KEY_NOT_ALLOWED' });
    expect(provider.deleted).toHaveLength(0);
  });

  it('deletes an IN-namespace object that fails image validation (delete is safe here)', async () => {
    const provider = new FakeProvider();
    const key = 'disputes/owner-a/x.png';
    provider.put(key, Buffer.from('not an image'), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(
        key,
        { prefix: 'disputes', dimensions: { minW: 1 } },
        'owner-a',
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_NOT_AN_IMAGE' });
    expect(provider.deleted).toEqual([key]);
  });

  it('rejects + deletes a zero-length in-namespace object', async () => {
    const provider = new FakeProvider();
    const key = 'disputes/owner-a/empty.png';
    provider.put(key, Buffer.alloc(0), 'image/png');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(key, { prefix: 'disputes', maxBytes: 1000 }, 'owner-a'),
    ).rejects.toMatchObject({ code: 'STORAGE_FILE_EMPTY' });
    expect(provider.deleted).toEqual([key]);
  });

  it('rejects + deletes when the sniffed format is not in the allowlist (do not trust head content-type)', async () => {
    const provider = new FakeProvider();
    const key = 'disputes/owner-a/lying.png';
    // A real PNG body, but the caller only allows jpeg/webp → format mismatch.
    provider.put(key, pngHeader(300, 300), 'image/jpeg');
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.verifyUpload(
        key,
        {
          prefix: 'disputes',
          allowedContentTypes: ['image/jpeg', 'image/webp'],
          dimensions: { minW: 1 },
        },
        'owner-a',
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_CONTENT_TYPE_NOT_ALLOWED' });
    expect(provider.deleted).toEqual([key]);
  });

  it('accepts any file when no dimensions are required (e.g. a PDF)', async () => {
    const provider = new FakeProvider();
    provider.put(KEY, Buffer.from('%PDF-1.7 ...'), 'application/pdf');
    const svc = new StorageService(provider, recordingLogger().logger);

    const meta = await svc.verifyUpload(KEY, {
      allowedContentTypes: ['application/pdf'],
      maxBytes: 25_000_000,
    });

    expect(meta.contentType).toBe('application/pdf');
    expect(provider.deleted).toHaveLength(0);
  });
});

describe('StorageService.deleteObject', () => {
  const owner = '0190a0c0-0000-7000-8000-000000000abc';

  it('deletes an object inside the owned namespace', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);
    const key = `avatars/${owner}/x.png`;
    provider.put(key, pngHeader(300, 300), 'image/png');

    await svc.deleteObject(key, { prefix: 'avatars' }, owner);
    expect(provider.deleted).toEqual([key]);
    expect(await provider.head(key)).toBeNull();
  });

  it('refuses a key outside the namespace — nothing touched', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);
    const foreign = 'avatars/0190a0c0-0000-7000-8000-000000000fff/x.png';
    provider.put(foreign, pngHeader(300, 300), 'image/png');

    await expect(
      svc.deleteObject(foreign, { prefix: 'avatars' }, owner),
    ).rejects.toMatchObject({ code: 'STORAGE_KEY_NOT_ALLOWED' });
    expect(provider.deleted).toEqual([]);
  });

  it('is idempotent — a missing object deletes without error', async () => {
    const provider = new FakeProvider();
    const svc = new StorageService(provider, recordingLogger().logger);
    await expect(
      svc.deleteObject(
        `avatars/${owner}/gone.png`,
        { prefix: 'avatars' },
        owner,
      ),
    ).resolves.toBeUndefined();
  });
});

describe('StorageService.isHealthy', () => {
  it('a reachable store is healthy even when the probe object is missing', async () => {
    const svc = new StorageService(
      new FakeProvider(),
      recordingLogger().logger,
    );
    await expect(svc.isHealthy()).resolves.toBe(true);
  });

  it('a throwing provider is unhealthy — logged, never thrown', async () => {
    const provider = new FakeProvider();
    provider.head = async () => {
      throw new Error('ECONNREFUSED');
    };
    const { logger, errors } = recordingLogger();
    const svc = new StorageService(provider, logger);

    await expect(svc.isHealthy()).resolves.toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.payload['op']).toBe('healthProbe');
  });
});
