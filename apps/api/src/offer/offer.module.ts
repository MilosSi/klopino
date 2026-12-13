import { Module } from '@nestjs/common';
import { ReservationModule } from '../reservation/reservation.module';
import { OfferCron } from './offer.cron';
import { OfferService } from './offer.service';
import { PriorityConsumeService } from './priority-consume.service';

@Module({
  // ReservationModule: close-with-cancel drives each waiting reservation
  // through the state machine (VENUE_CANCEL) inside the adjust transaction.
  imports: [ReservationModule],
  providers: [OfferService, OfferCron, PriorityConsumeService],
  exports: [OfferService],
})
export class OfferModule {}
