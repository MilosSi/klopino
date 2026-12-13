import {
  Body,
  Controller,
  Inject,
  NotFoundException,
  Post,
  UnprocessableEntityException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../../auth/public.decorator';
import { MockUploadFieldsDto, MockUploadResponseDto } from './mock-storage.dto';
import { MockStorageProvider } from './providers/mock-storage.provider';
import { STORAGE_PROVIDER, type StorageProvider } from './storage.types';

/** The uploaded part as multer's memory storage delivers it. */
interface UploadedPart {
  buffer: Buffer;
  mimetype?: string;
}

/** Presigned uploads cap at 25MB (dispute photos); allow a little headroom. */
const MAX_MOCK_UPLOAD_BYTES = 30_000_000;

/**
 * HTTP ingest for the MOCK storage provider — the stand-in for the store's
 * presigned-POST endpoint. A real store (S3/minio) receives the multipart form
 * itself; the in-memory mock has no server, so out-of-process clients (the
 * Playwright e2e stack, dev apps) POST the exact same form here and the bytes
 * land in the provider's map, ready for verifyUpload.
 *
 * Unauthenticated by design (so is a real presigned POST target) and inert
 * outside mock mode: with any other provider the route 404s before touching
 * anything, so production (STORAGE_PROVIDER=s3) never exposes an ingest.
 */
@Controller('dev/mock-storage')
export class MockStorageController {
  constructor(
    @Inject(STORAGE_PROVIDER) private readonly provider: StorageProvider,
  ) {}

  @Public()
  @Post('post')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_MOCK_UPLOAD_BYTES } }),
  )
  @ZodSerializerDto(MockUploadResponseDto)
  upload(
    @Body() fields: MockUploadFieldsDto,
    @UploadedFile() file?: UploadedPart,
  ): { key: string } {
    // Transport gate, not business logic: the endpoint only exists in mock mode.
    if (!(this.provider instanceof MockStorageProvider)) {
      throw new NotFoundException();
    }
    if (!file) throw new UnprocessableEntityException('file part missing');
    this.provider.put(
      fields.key,
      file.buffer,
      fields['Content-Type'] ?? file.mimetype,
    );
    return { key: fields.key };
  }
}
