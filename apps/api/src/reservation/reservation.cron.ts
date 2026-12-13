import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CronHeartbeatService } from '../infra/cron-heartbeat.service';
import { ReservationService } from './reservation.service';

@Injectable()
export class ReservationCron {
  constructor(
    private readonly reservations: ReservationService,
    private readonly heartbeat: CronHeartbeatService,
  ) {}

  /**
   * Sweep for reservations past their no-show deadline and auto-close them (O8).
   * Runs every 10 minutes so billing lands promptly after the grace window.
   * In-process scheduler — see the note in offer.cron.ts about scaling beyond a
   * single API instance. The transition is idempotent, so an overlapping run is
   * safe.
   */
  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'auto-close' })
  async sweep(): Promise<void> {
    await this.heartbeat.run('auto-close', () =>
      this.reservations.autoCloseDue(),
    );
  }
}
