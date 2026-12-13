import { Global, Module } from '@nestjs/common';
import { CronHeartbeatService } from './cron-heartbeat.service';
import { ErrorReporter } from './error-reporter.service';

/**
 * Cron heartbeat + central error reporting. Global (same pattern as
 * Storage/Email) so the four cron-owning modules — offer, reservation,
 * billing, push — get the wrapper without each importing it explicitly.
 */
@Global()
@Module({
  providers: [CronHeartbeatService, ErrorReporter],
  exports: [CronHeartbeatService, ErrorReporter],
})
export class HeartbeatModule {}
