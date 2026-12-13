import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PriorityTokenModule } from '../priority-token/priority-token.module';
import { ReservationModule } from '../reservation/reservation.module';
import { DisputeController } from './dispute.controller';
import { DisputeService } from './dispute.service';

@Module({
  imports: [AuthModule, ReservationModule, PriorityTokenModule],
  controllers: [DisputeController],
  providers: [DisputeService],
})
export class DisputeModule {}
