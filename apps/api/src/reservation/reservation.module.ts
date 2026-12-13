import { Module } from '@nestjs/common';
import { PriorityTokenModule } from '../priority-token/priority-token.module';
import { ReservationCron } from './reservation.cron';
import { ReservationService } from './reservation.service';

@Module({
  // PriorityTokenModule: the O13 earn hook fires on a late VENUE_CANCEL.
  imports: [PriorityTokenModule],
  providers: [ReservationService, ReservationCron],
  exports: [ReservationService],
})
export class ReservationModule {}
