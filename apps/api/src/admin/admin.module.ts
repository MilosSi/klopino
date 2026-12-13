import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { PriorityTokenModule } from '../priority-token/priority-token.module';
import { ReservationModule } from '../reservation/reservation.module';
import { VenueService } from '../venue/venue.service';
import { AdminMetricsController } from './admin-metrics.controller';
import { AdminMetricsService } from './admin-metrics.service';
import { AdminBuyerController } from './admin-buyer.controller';
import { AdminBuyerService } from './admin-buyer.service';
import { AdminChainController } from './admin-chain.controller';
import { AdminChainService } from './admin-chain.service';
import { AdminDisputeController } from './admin-dispute.controller';
import { AdminDisputeService } from './admin-dispute.service';
import { AdminInvoiceController } from './admin-invoice.controller';
import { AdminInvoiceService } from './admin-invoice.service';
import { AdminStaffController } from './admin-staff.controller';
import { AdminStaffService } from './admin-staff.service';
import { AdminVenueController } from './admin-venue.controller';
import { ChainOnboardingService } from './chain-onboarding.service';

// StorageModule + AuditModule + DbModule are @Global, so they're not imported
// here. VenueService is provided directly (it only depends on those globals),
// avoiding importing VenueModule and re-registering its controllers.
@Module({
  imports: [AuthModule, ReservationModule, BillingModule, PriorityTokenModule],
  controllers: [
    AdminDisputeController,
    AdminVenueController,
    AdminBuyerController,
    AdminInvoiceController,
    AdminChainController,
    AdminMetricsController,
    AdminStaffController,
  ],
  providers: [
    AdminDisputeService,
    VenueService,
    AdminBuyerService,
    AdminChainService,
    AdminInvoiceService,
    ChainOnboardingService,
    AdminMetricsService,
    AdminStaffService,
  ],
})
export class AdminModule {}
