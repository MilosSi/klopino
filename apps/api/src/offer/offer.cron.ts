import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { belgradeDateISO, belgradeHour } from '@so/domain';
import { CronHeartbeatService } from '../infra/cron-heartbeat.service';
import { OfferService } from './offer.service';

@Injectable()
export class OfferCron {
  constructor(
    private readonly offers: OfferService,
    private readonly heartbeat: CronHeartbeatService,
  ) {}

  /**
   * Auto-publish the day's offers, hourly on the hour, Europe/Belgrade. Each
   * template publishes at the first hourly tick at/after its own configured
   * publishTimeLocal — the catch-up gate in `publishForDate` self-heals a
   * missed tick (downtime, deploy) within the same day, and the (venue,date)
   * unique index keeps every tick exactly-once regardless of how many times
   * a template's hour is re-checked. A whole missed DAY is not
   * backfilled. NOTE: @nestjs/schedule runs in-process — with
   * multiple API instances this fires per instance; safe today because of the
   * unique index, but a distributed lock / dedicated worker is needed before
   * scaling beyond one instance.
   */
  @Cron('0 * * * *', { name: 'auto-publish', timeZone: 'Europe/Belgrade' })
  async publishToday(): Promise<void> {
    const now = new Date();
    await this.heartbeat.run('auto-publish', () =>
      this.offers.publishForDate(belgradeDateISO(now), belgradeHour(now)),
    );
  }
}
