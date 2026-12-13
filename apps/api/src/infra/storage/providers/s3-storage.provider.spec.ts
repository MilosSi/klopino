import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { S3StorageProvider, type S3StorageConfig } from './s3-storage.provider';

vi.mock('@aws-sdk/s3-presigned-post', () => ({
  createPresignedPost: vi.fn(async () => ({
    url: 'http://localhost:9000/klopino',
    fields: { key: 'k', 'Content-Type': 'image/png' },
  })),
}));

const mockedPost = vi.mocked(createPresignedPost);

const CONFIG: S3StorageConfig = {
  endpoint: 'http://localhost:9000',
  region: 'us-east-1',
  accessKeyId: 'minioadmin',
  secretAccessKey: 'minioadmin',
  bucket: 'klopino',
  forcePathStyle: true,
  presignTtlSeconds: 900,
};

type AnyCommand = HeadObjectCommand | GetObjectCommand | DeleteObjectCommand;

function spySend(impl: (cmd: AnyCommand) => unknown) {
  return vi
    .spyOn(S3Client.prototype, 'send')
    .mockImplementation(async (cmd: unknown) => impl(cmd as AnyCommand));
}

describe('S3StorageProvider', () => {
  beforeEach(() => {
    mockedPost.mockClear();
    vi.restoreAllMocks();
  });

  it('presignPost sets the bucket/key, content-type condition and size range', async () => {
    const provider = new S3StorageProvider(CONFIG);

    const post = await provider.presignPost('logos/a.png', 'image/png', 1000);

    expect(post.url).toContain('klopino');
    const [, params] = mockedPost.mock.calls[0] ?? [];
    expect(params).toMatchObject({
      Bucket: 'klopino',
      Key: 'logos/a.png',
      Fields: { 'Content-Type': 'image/png' },
      Expires: 900,
    });
    expect(params?.Conditions).toEqual(
      expect.arrayContaining([
        ['content-length-range', 1, 1000],
        ['eq', '$Content-Type', 'image/png'],
      ]),
    );
  });

  it('presignPost omits the size range when no cap is given', async () => {
    const provider = new S3StorageProvider(CONFIG);
    await provider.presignPost('logos/a.png', 'image/png');
    const [, params] = mockedPost.mock.calls[0] ?? [];
    const hasRange = (params?.Conditions ?? []).some(
      (c) => Array.isArray(c) && c[0] === 'content-length-range',
    );
    expect(hasRange).toBe(false);
  });

  it('head returns size + content-type for an existing object', async () => {
    const provider = new S3StorageProvider(CONFIG);
    let seen: AnyCommand | undefined;
    spySend((cmd) => {
      seen = cmd;
      return { ContentLength: 123, ContentType: 'image/png' };
    });

    const meta = await provider.head('logos/a.png');

    expect(seen).toBeInstanceOf(HeadObjectCommand);
    expect(meta).toEqual({ contentLength: 123, contentType: 'image/png' });
  });

  it('head returns null for a missing object (404)', async () => {
    const provider = new S3StorageProvider(CONFIG);
    spySend(() => {
      throw Object.assign(new Error('not found'), {
        $metadata: { httpStatusCode: 404 },
      });
    });
    expect(await provider.head('logos/missing.png')).toBeNull();
  });

  it('readHeadBytes ranges the first n bytes', async () => {
    const provider = new S3StorageProvider(CONFIG);
    let seen: GetObjectCommand | undefined;
    spySend((cmd) => {
      seen = cmd as GetObjectCommand;
      return {
        Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
      };
    });

    const buf = await provider.readHeadBytes('logos/a.png', 10);

    expect(seen).toBeInstanceOf(GetObjectCommand);
    expect(seen?.input.Range).toBe('bytes=0-9');
    expect([...buf]).toEqual([1, 2, 3]);
  });

  it('delete issues a DeleteObjectCommand', async () => {
    const provider = new S3StorageProvider(CONFIG);
    let seen: AnyCommand | undefined;
    spySend((cmd) => {
      seen = cmd;
      return {};
    });
    await provider.delete('logos/a.png');
    expect(seen).toBeInstanceOf(DeleteObjectCommand);
    expect((seen as DeleteObjectCommand).input).toMatchObject({
      Bucket: 'klopino',
      Key: 'logos/a.png',
    });
  });
});
