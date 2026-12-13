import { Module } from '@nestjs/common';
import { InvoicePdfService } from './invoice-pdf.service';
import { InvoiceStatementService } from './invoice-statement.service';
import { InvoiceCron } from './invoice.cron';
import { InvoiceService } from './invoice.service';

@Module({
  providers: [
    InvoiceService,
    InvoiceStatementService,
    InvoicePdfService,
    InvoiceCron,
  ],
  exports: [InvoiceService, InvoiceStatementService, InvoicePdfService],
})
export class BillingModule {}
