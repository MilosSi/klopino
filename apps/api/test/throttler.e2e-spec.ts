// Import order matters: this side-effect sets the low rate limit in
// process.env before app.module is evaluated (ConfigModule reads env eagerly).
import './setup/low-rate-limit';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module';

describe('Rate limiting (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.RATE_LIMIT_LIMIT;
    delete process.env.RATE_LIMIT_TTL_MS;
  });

  it('returns 429 once the per-window limit is exceeded', async () => {
    const server = app.getHttpServer();
    await request(server).get('/').expect(200);
    await request(server).get('/').expect(200);
    await request(server).get('/').expect(429);
  });
});
