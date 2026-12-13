import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { ChainController } from '../chain/chain.controller';
import { ChainSettingsService } from '../chain/chain-settings.service';
import { DailyOfferController } from '../offer/daily-offer.controller';
import { OfferModule } from '../offer/offer.module';
import { ReservationController } from '../reservation/reservation.controller';
import { ReservationModule } from '../reservation/reservation.module';
import {
  BagCategoryController,
  OfferTemplateController,
} from './offer-template.controller';
import { OfferTemplateService } from './offer-template.service';
import { VenueController } from './venue.controller';
import { VenueReservationService } from './venue-reservation.service';
import { VenueService } from './venue.service';

@Module({
  imports: [AuthModule, ReservationModule, OfferModule, BillingModule],
  controllers: [
    VenueController,
    ReservationController,
    DailyOfferController,
    OfferTemplateController,
    BagCategoryController,
    ChainController,
  ],
  providers: [
    VenueService,
    VenueReservationService,
    OfferTemplateService,
    ChainSettingsService,
  ],
})
export class VenueModule {}
