import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import {
  reqLogSerializer,
  resLogSerializer,
} from './common/req-log-serializer';
import { requestIdFrom } from './common/request-id';
import { safeError } from './infra/safe-error';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AdminModule } from './admin/admin.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { IpAllowlistGuard } from './auth/ip-allowlist.guard';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RbacGuard } from './auth/rbac.guard';
import { BillingModule } from './billing/billing.module';
import { BuyerModule } from './buyer/buyer.module';
import { ChainPerformanceModule } from './chain-performance/chain-performance.module';
import { MeModule } from './me/me.module';
import { CatchAllExceptionFilter } from './common/catch-all-exception.filter';
import { DomainExceptionFilter } from './common/domain-exception.filter';
import { Env, validateEnv } from './config/env';
import { DbModule } from './db/db.module';
import { DisputeModule } from './dispute/dispute.module';
import { HealthController } from './health.controller';
import { HealthDeepController } from './health-deep.controller';
import { HealthDeepService } from './health-deep.service';
import { EmailModule } from './infra/email/email.module';
import { HeartbeatModule } from './infra/heartbeat.module';
import { StorageModule } from './infra/storage/storage.module';
import { NoteModule } from './note/note.module';
import { PushModule } from './push/push.module';
import { PriorityTokenModule } from './priority-token/priority-token.module';
import { PartnerLeadModule } from './partner-lead/partner-lead.module';
import { RatingModule } from './rating/rating.module';
import { OfferModule } from './offer/offer.module';
import { ReservationModule } from './reservation/reservation.module';
import { StaffModule } from './staff/staff.module';
import { OverviewModule } from './overview/overview.module';
import { VenueModule } from './venue/venue.module';

const logErrorSerializer = (value: unknown): unknown =>
  value instanceof Error ? safeError(value) : value;

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL', { infer: true }),
          // Pretty logs only in local dev; test and prod stay structured JSON.
          transport:
            config.get('NODE_ENV', { infer: true }) === 'development'
              ? { target: 'pino-pretty' }
              : undefined,
          // requestId: honour an incoming X-Request-Id or generate one, bind it
          // to every log line for this request, and echo it on the response.
          genReqId: (req: IncomingMessage, res: ServerResponse) => {
            const id = requestIdFrom(req.headers['x-request-id']);
            res.setHeader('x-request-id', id);
            return id;
          },
          // Autologged request lines must never carry admin-search PII
          // (?q=email/phone). pino-http emits it via TWO carriers — the `url`
          // (originalUrl, query string attached) AND a separate structured
          // `query` field — so the serializer whitelists safe fields rather
          // than stripping one carrier and leaving the other. See
          // reqLogSerializer for the measured leak this closes.
          serializers: {
            req: reqLogSerializer,
            res: resLogSerializer,
            // Any error object logged under these keys is reduced to a
            // value-free shape (failed queries embed bound values).
            err: logErrorSerializer,
            error: logErrorSerializer,
          },
          // Structural masking so PII/secrets never reach logs.
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.body.phone',
              // Pickup codes and one-time codes travel as `code`.
              'req.body.code',
              'req.body.password',
              'req.body.refreshToken',
            ],
            remove: true,
          },
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [
          {
            ttl: config.get('RATE_LIMIT_TTL_MS', { infer: true }),
            limit: config.get('RATE_LIMIT_LIMIT', { infer: true }),
          },
        ],
        // e2e-only kill switch (guard: production refuses to boot with it on).
        // A common option, so it also skips per-route @Throttle overrides —
        // the Playwright suite logs staff in via the REAL form many times a
        // minute from one IP and would trip the 5/min auth limits.
        skipIf: () => config.get('RATE_LIMIT_DISABLED', { infer: true }),
      }),
    }),
    ScheduleModule.forRoot(),
    DbModule,
    AuditModule,
    StorageModule,
    EmailModule,
    HeartbeatModule,
    AuthModule,
    VenueModule,
    OverviewModule,
    ChainPerformanceModule,
    ReservationModule,
    OfferModule,
    BillingModule,
    MeModule,
    BuyerModule,
    DisputeModule,
    AdminModule,
    StaffModule,
    NoteModule,
    PushModule,
    RatingModule,
    PriorityTokenModule,
    PartnerLeadModule,
  ],
  controllers: [HealthController, HealthDeepController],
  providers: [
    HealthDeepService,
    // Filters: Nest matches global filters in REVERSE registration order, so
    // the catch-all MUST come first — DomainExceptionFilter then wins for the
    // domain errors it @Catch-es and only unknowns fall through to Sentry.
    { provide: APP_FILTER, useClass: CatchAllExceptionFilter },
    // Map domain errors → stable HTTP status + code (no message/stack leaks).
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Auth is GLOBAL and fail-closed: every route requires a valid token unless
    // it is marked @Public(). Order matters — Jwt attaches the principal, then
    // Rbac reads it (Nest runs global guards in registration order).
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Needs the principal JwtAuthGuard attached: restricts ADMIN sessions.
    { provide: APP_GUARD, useClass: IpAllowlistGuard },
    { provide: APP_GUARD, useClass: RbacGuard },
    // Validate every request body/query/param against its Zod DTO...
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    // ...and whitelist every response through its @ZodSerializerDto.
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
export class AppModule {}
