import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';

/**
 * Auth is a GLOBAL guard (fail-closed). A route is authenticated unless it
 * is explicitly `@Public()`. These assertions are DB-free: 401 is decided by the
 * global JwtAuthGuard before any DB access, and the @Public() routes hit here
 * fail validation (400) without touching the DB.
 */
describe('Global JwtAuthGuard fail-closed + @Public() opt-out (e2e, DB-free)', () => {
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

  // --- fail-closed: a protected route with NO token must be rejected ---

  it('401 on a protected staff route (GET /venues) without a token', async () => {
    const res = await request(app.getHttpServer()).get('/venues');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_UNAUTHENTICATED');
  });

  it('401 on a protected buyer route (GET /me) without a token', async () => {
    const res = await request(app.getHttpServer()).get('/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_UNAUTHENTICATED');
  });

  it('401 on a protected admin route (GET /admin/disputes) without a token', async () => {
    const res = await request(app.getHttpServer()).get('/admin/disputes');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_UNAUTHENTICATED');
  });

  // --- @Public(): reachable without a token (NOT 401) ---

  it('reaches GET / (health) without a token → 200', async () => {
    const res = await request(app.getHttpServer()).get('/');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('reaches POST /auth/buyer/register without a token (no 401)', async () => {
    // Malformed body → 400 from validation, proving the route is reachable
    // (the auth guard never fired). The point is: NOT 401.
    const res = await request(app.getHttpServer())
      .post('/auth/buyer/register')
      .send({ name: '', email: 'nope', password: 'x', phone: 'x' });
    expect(res.status).not.toBe(401);
    expect(res.status).toBe(400);
  });

  it('reaches POST /auth/login without a token (no 401)', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nope', password: '' });
    expect(res.status).not.toBe(401);
    expect(res.status).toBe(400);
  });
});
