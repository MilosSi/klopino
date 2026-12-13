import * as Sentry from '@sentry/nestjs';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { pino } from 'pino';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { validatedEnv } from './config/env';
import { safeError, scrubSentryEvent } from './infra/safe-error';

// Sentry must exist BEFORE the Nest app does, so bootstrap failures (bad
// config, module init crashes) are captured too. That forces a documented
// exception to the validatedEnv() rule: the DSN is read straight from
// process.env here; the env schema still declares SENTRY_DSN for typing/docs.
// Errors only for the pilot — no tracing, no profiling.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    // SENTRY_ENVIRONMENT separates staging from production — both run with
    // NODE_ENV=production (the prod boot guards must hold on staging too).
    environment:
      process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    // Manual capture only: every event flows through ErrorReporter / the
    // catch-all filter / the hook below. No default integrations = no
    // monkey-patched http/OTel machinery and no double-capture of the
    // process-level events our own hook already reports.
    defaultIntegrations: false,
    // Failed-query messages carry bound values (emails, hashes) — strip them.
    beforeSend: scrubSentryEvent,
  });
}

// A rejection nobody awaited never reaches the request pipeline or the cron
// wrapper — this hook is its only witness. It can fire before the Nest app
// (and its DI logger) exists, so it uses a plain pino instance + Sentry
// directly (the ErrorReporter equivalent at process scope). Log-and-continue:
// containment over crash, same stance as the cron heartbeat wrapper.
const processLogger = pino({ name: 'process' });
process.on('unhandledRejection', (reason) => {
  processLogger.error({ error: safeError(reason) }, 'unhandled rejection');
  if (Sentry.isInitialized()) {
    Sentry.captureException(reason);
  }
});

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  // Use the exact object ConfigModule validated at boot. Re-validating
  // process.env here would lose transformed values (e.g. the CORS_ORIGINS
  // array), because @nestjs/config only writes scalars back to process.env.
  const env = validatedEnv();
  configureApp(app, env);

  await app.listen(env.PORT);
}
void bootstrap();
