import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { previousBillingPeriod } from '@so/domain';
import { CronHeartbeatService } from '../infra/cron-heartbeat.service';
import { InvoiceService } from './invoice.service';

@Injectable()
export class InvoiceCron {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly heartbeat: CronHeartbeatService,
  ) {}

  /**
   * At 00:00 Europe/Belgrade on the 1st, draft invoices for the month that
   * just ended. Runs in-process (single API instance); generation is an
   * idempotent upsert, so a double fire is harmless.
   */
  @Cron(CronExpression.EVERY_1ST_DAY_OF_MONTH_AT_MIDNIGHT, {
    name: 'monthly-invoice',
    timeZone: 'Europe/Belgrade',
  })
  async draftPreviousMonth(): Promise<void> {
    const period = previousBillingPeriod(new Date());
    await this.heartbeat.run('monthly-invoice', () =>
      this.invoices.generateDraftFor(period),
    );
  }
}
