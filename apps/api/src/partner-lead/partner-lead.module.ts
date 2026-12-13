import { Module } from '@nestjs/common';
import { PartnerLeadController } from './partner-lead.controller';
import { PartnerLeadService } from './partner-lead.service';

// EmailService comes from the global EmailModule — no import needed here.
@Module({
  controllers: [PartnerLeadController],
  providers: [PartnerLeadService],
})
export class PartnerLeadModule {}
