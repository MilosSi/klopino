import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { createStorageProvider } from './storage.module';
import { MockStorageProvider } from './providers/mock-storage.provider';
import { S3StorageProvider } from './providers/s3-storage.provider';

/** A ConfigService stand-in backed by a plain values map. */
function fakeConfig(values: Partial<Env>): ConfigService<Env, true> {
  return {
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>;
}

const BASE: Partial<Env> = {
  S3_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY_ID: 'minioadmin',
  S3_SECRET_ACCESS_KEY: 'minioadmin',
  S3_BUCKET: 'klopino',
  S3_FORCE_PATH_STYLE: true,
  S3_PRESIGN_TTL_S: 900,
};

describe('createStorageProvider', () => {
  it('returns the mock provider when STORAGE_PROVIDER=mock', () => {
    const provider = createStorageProvider(
      fakeConfig({ ...BASE, STORAGE_PROVIDER: 'mock' }),
    );
    expect(provider).toBeInstanceOf(MockStorageProvider);
  });

  it('returns the S3 provider when STORAGE_PROVIDER=s3', () => {
    const provider = createStorageProvider(
      fakeConfig({ ...BASE, STORAGE_PROVIDER: 's3' }),
    );
    expect(provider).toBeInstanceOf(S3StorageProvider);
  });
});
