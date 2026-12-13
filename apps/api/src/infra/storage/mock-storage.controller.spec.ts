import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MockStorageController } from './mock-storage.controller';
import { MockStorageProvider } from './providers/mock-storage.provider';
import type { StorageProvider } from './storage.types';

/** A non-mock provider stand-in — the controller must refuse to touch it. */
const nonMockProvider: StorageProvider = {
  presignPost: async () => {
    throw new Error('never called');
  },
  presignDownload: async () => {
    throw new Error('never called');
  },
  head: async () => null,
  readHeadBytes: async () => Buffer.alloc(0),
  delete: async () => undefined,
};

describe('MockStorageController', () => {
  it('stores the posted bytes under the given key, Content-Type field first', async () => {
    const provider = new MockStorageProvider(900);
    const controller = new MockStorageController(provider);
    const res = controller.upload(
      { key: 'disputes/b1/photo.png', 'Content-Type': 'image/png' },
      { buffer: Buffer.from('abc'), mimetype: 'application/octet-stream' },
    );
    expect(res).toEqual({ key: 'disputes/b1/photo.png' });
    expect(await provider.head('disputes/b1/photo.png')).toEqual({
      contentLength: 3,
      contentType: 'image/png',
    });
  });

  it('falls back to the part mimetype when no Content-Type field was sent', async () => {
    const provider = new MockStorageProvider(900);
    new MockStorageController(provider).upload(
      { key: 'k' },
      { buffer: Buffer.from('x'), mimetype: 'image/webp' },
    );
    expect(await provider.head('k')).toEqual({
      contentLength: 1,
      contentType: 'image/webp',
    });
  });

  it('404s with any non-mock provider — production never exposes an ingest', () => {
    const controller = new MockStorageController(nonMockProvider);
    expect(() =>
      controller.upload({ key: 'k' }, { buffer: Buffer.alloc(1) }),
    ).toThrow(NotFoundException);
  });

  it('422s when the multipart file part is missing', () => {
    const controller = new MockStorageController(new MockStorageProvider(900));
    expect(() => controller.upload({ key: 'k' }, undefined)).toThrow(
      UnprocessableEntityException,
    );
  });
});
