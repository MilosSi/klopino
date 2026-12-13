import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';

describe('Security rails (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    process.env.CORS_ORIGINS = 'http://allowed.test';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.CORS_ORIGINS;
  });

  it('sets helmet security headers', async () => {
    const res = await request(app.getHttpServer()).get('/');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('returns an x-request-id header', async () => {
    const res = await request(app.getHttpServer()).get('/');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('echoes an incoming x-request-id', async () => {
    const res = await request(app.getHttpServer())
      .get('/')
      .set('x-request-id', 'test-req-123');
    expect(res.headers['x-request-id']).toBe('test-req-123');
  });

  it('reflects an allowed CORS origin', async () => {
    const res = await request(app.getHttpServer())
      .get('/')
      .set('Origin', 'http://allowed.test');
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://allowed.test',
    );
  });

  it('does not reflect a disallowed CORS origin', async () => {
    const res = await request(app.getHttpServer())
      .get('/')
      .set('Origin', 'http://evil.test');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
