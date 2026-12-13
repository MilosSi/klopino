import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createDbClient, type DbClient } from '@so/db/client';
import { Env } from '../config/env';

/** Injection token for the Drizzle client. */
export const DB_CLIENT = Symbol('DB_CLIENT');
export type { DbClient };

@Global()
@Module({
  providers: [
    {
      provide: DB_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        createDbClient(config.get('DATABASE_URL', { infer: true })),
    },
  ],
  exports: [DB_CLIENT],
})
export class DbModule {}
