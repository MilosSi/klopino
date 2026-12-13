import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import { AuthModule } from '../auth/auth.module';
import { FollowService } from './follow.service';
import { InboxService } from './inbox.service';
import { ExpoPushProvider } from './providers/expo-push.provider';
import { MockPushProvider } from './providers/mock-push.provider';
import { PushController } from './push.controller';
import { PushCron } from './push.cron';
import { PushTokenService } from './push-token.service';
import { PushSenderService } from './push-sender.service';
import { PUSH_PROVIDER, type PushProvider } from './push.types';

/** Env → provider (same pattern as email/storage): a new backend = enum value + a line here. */
const REGISTRY: Record<
  Env['PUSH_PROVIDER'],
  (config: ConfigService<Env, true>, logger: PinoLogger) => PushProvider
> = {
  mock: () => new MockPushProvider(),
  expo: (_config, logger) => new ExpoPushProvider(logger),
};

export function createPushProvider(
  config: ConfigService<Env, true>,
  logger: PinoLogger,
): PushProvider {
  return REGISTRY[config.get('PUSH_PROVIDER', { infer: true })](config, logger);
}

// Global so business modules (reservation, offer, admin) can fire sends
// without each importing the module explicitly — same as Storage/Email.
@Global()
@Module({
  imports: [AuthModule],
  controllers: [PushController],
  providers: [
    {
      provide: PUSH_PROVIDER,
      inject: [ConfigService, PinoLogger],
      useFactory: createPushProvider,
    },
    PushTokenService,
    FollowService,
    InboxService,
    PushSenderService,
    PushCron,
  ],
  exports: [PushTokenService, FollowService, PushSenderService],
})
export class PushModule {}
