import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ReservationModule } from '../reservation/reservation.module';
import { BuyerOfferService } from './buyer-offer.service';
import { BuyerReservationController } from './buyer-reservation.controller';
import { BuyerReservationService } from './buyer-reservation.service';
import { OfferController } from './offer.controller';

@Module({
  imports: [AuthModule, ReservationModule],
  controllers: [OfferController, BuyerReservationController],
  providers: [BuyerOfferService, BuyerReservationService],
  exports: [BuyerReservationService],
})
export class BuyerModule {}
