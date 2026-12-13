import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Env } from './config/env';

/**
 * Transport hardening applied to the app instance. Lives here (not in
 * AppModule) so main.ts and e2e tests configure the app identically.
 */
export function configureApp(app: NestExpressApplication, env: Env): void {
  // req.ip (IP allowlist, rate-limiter bucketing) resolves X-Forwarded-For
  // only when the deployment explicitly says which proxies to trust.
  if (env.TRUST_PROXY !== false) app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : false,
    credentials: true,
  });
  app.useBodyParser('json', { limit: env.BODY_LIMIT });
  app.useBodyParser('urlencoded', { extended: true, limit: env.BODY_LIMIT });
}
