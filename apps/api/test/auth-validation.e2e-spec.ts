import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';

describe('Auth validation + authN (e2e, DB-free)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());

  it('400 on a malformed login body', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nope', password: '' });
    expect(res.status).toBe(400);
  });

  it('400 on a malformed buyer registration', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send({ name: '', email: 'nope', password: 'short', phone: 'abc' });
    expect(res.status).toBe(400);
  });

  it('400 when confirmPassword does not match (contract-level rule)', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send({
        name: 'Ana Anić',
        email: 'ana@primer.test',
        password: 'Str0ngP@ssword',
        confirmPassword: 'Different-pw1',
        phone: '+381601234567',
      });
    expect(res.status).toBe(400);
  });

  it('401 on GET /me without a token', async () => {
    const res = await request(app.getHttpServer()).get('/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_UNAUTHENTICATED');
  });

  it('401 on GET /venues without a token', async () => {
    const res = await request(app.getHttpServer()).get('/venues');
    expect(res.status).toBe(401);
  });

  it('401 on a forged bearer token', async () => {
    const res = await request(app.getHttpServer())
      .get('/me')
      .set('authorization', 'Bearer not.a.jwt');
    expect(res.status).toBe(401);
  });
});
