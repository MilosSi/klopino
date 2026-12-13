import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { MockStorageController } from './mock-storage.controller';
import { MockStorageProvider } from './providers/mock-storage.provider';
import { S3StorageProvider } from './providers/s3-storage.provider';
import { StorageService } from './storage.service';
import { STORAGE_PROVIDER, type StorageProvider } from './storage.types';

/**
 * Env → provider. Adding a backend = a new enum value in `Env['STORAGE_PROVIDER']`
 * (which makes this record fail to typecheck until covered) + a line here.
 */
const REGISTRY: Record<
  Env['STORAGE_PROVIDER'],
  (config: ConfigService<Env, true>) => StorageProvider
> = {
  mock: (config) =>
    new MockStorageProvider(
      config.get('S3_PRESIGN_TTL_S', { infer: true }),
      // The mock's presigned-POST target is served by this very API process
      // (MockStorageController) — dev/test runs bind localhost.
      `http://localhost:${config.get('PORT', { infer: true })}/dev/mock-storage/post`,
    ),
  s3: (config) =>
    new S3StorageProvider({
      endpoint: config.get('S3_ENDPOINT', { infer: true }),
      region: config.get('S3_REGION', { infer: true }),
      accessKeyId: config.get('S3_ACCESS_KEY_ID', { infer: true }),
      secretAccessKey: config.get('S3_SECRET_ACCESS_KEY', { infer: true }),
      bucket: config.get('S3_BUCKET', { infer: true }),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
      presignTtlSeconds: config.get('S3_PRESIGN_TTL_S', { infer: true }),
    }),
};

export function createStorageProvider(
  config: ConfigService<Env, true>,
): StorageProvider {
  return REGISTRY[config.get('STORAGE_PROVIDER', { infer: true })](config);
}

@Global()
@Module({
  // Mock-only ingest route; with the s3 provider it 404s (see the controller).
  controllers: [MockStorageController],
  providers: [
    {
      provide: STORAGE_PROVIDER,
      inject: [ConfigService],
      useFactory: createStorageProvider,
    },
    StorageService,
  ],
  // Export the token too so e2e suites can `.overrideProvider(STORAGE_PROVIDER)`.
  exports: [StorageService, STORAGE_PROVIDER],
})
export class StorageModule {}
