import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AdminInvoiceStatement } from '@so/contracts';
import type { DbClient } from '@so/db/client';
import { invoices } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { invoiceDueAt } from '@so/domain';
import { and, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import { DB_CLIENT } from '../db/db.module';
import type { EmailAttachment } from '../infra/email/email.types';
import { InvoicePdfError } from './invoice-pdf.errors';
import {
  renderInvoicePdf,
  type InvoiceIssuer,
  type InvoicePdfData,
} from './invoice-pdf';
import { InvoiceStatementService } from './invoice-statement.service';

/** A rendered download: filename + bytes. Controllers map it to a stream. */
export interface InvoicePdfFile {
  filename: string;
  content: Buffer;
}

/**
 * Issued-invoice PDFs. The document is NEVER stored: an issued invoice
 * is frozen (issue guard), so the PDF is reproducible on demand from the
 * shared statement projection. One generator serves the admin download, the
 * owner download and the issue-mail attachment.
 */
@Injectable()
export class InvoicePdfService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly statements: InvoiceStatementService,
    private readonly config: ConfigService<Env, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InvoicePdfService.name);
  }

  /**
   * The issuer block from env — null when ANY value is missing (dev without
   * placeholders). Production can never be null: the boot guard requires all.
   */
  issuerFromConfig(): InvoiceIssuer | null {
    const get = (key: keyof Env): string | undefined =>
      this.config.get(key, { infer: true }) as string | undefined;
    const name = get('INVOICE_ISSUER_NAME');
    const address = get('INVOICE_ISSUER_ADDRESS');
    const registrationNumber = get('INVOICE_ISSUER_REG_NUMBER');
    const pib = get('INVOICE_ISSUER_PIB');
    const bank = get('INVOICE_ISSUER_BANK');
    const account = get('INVOICE_ISSUER_ACCOUNT');
    if (!name || !address || !registrationNumber || !pib || !bank || !account) {
      return null;
    }
    return { name, address, registrationNumber, pib, bank, account };
  }

  /** ADMIN download — any invoice id; DRAFT → 409 INVOICE_NOT_ISSUED. */
  async adminPdf(invoiceId: string): Promise<InvoicePdfFile> {
    return this.render(await this.statements.statement(invoiceId));
  }

  /**
   * CHAIN_OWNER download — ownership decided IN the query (id + chainId +
   * not-deleted); a foreign chain's invoice yields 404, never 403 (no
   * existence leak). The chainId comes from the authenticated session.
   */
  async chainPdf(chainId: string, invoiceId: string): Promise<InvoicePdfFile> {
    const [owned] = await this.db
      .select({ id: invoices.id })
      .from(invoices)
      .where(
        and(
          eq(invoices.id, invoiceId),
          eq(invoices.chainId, chainId),
          notDeleted(invoices),
        ),
      );
    if (!owned) throw new NotFoundException();
    return this.adminPdf(invoiceId);
  }

  /**
   * The issue-mail attachment for an invoice that JUST transitioned to
   * ISSUED. Returns null (with a warn) when the issuer config is incomplete —
   * the mail then goes without the PDF; it never fails the issue.
   */
  async attachmentFor(invoiceId: string): Promise<EmailAttachment | null> {
    if (this.issuerFromConfig() === null) {
      this.logger.warn(
        { action: 'INVOICE_PDF_SKIPPED', targetId: invoiceId },
        'invoice PDF skipped — INVOICE_ISSUER_* config is incomplete',
      );
      return null;
    }
    const file = await this.adminPdf(invoiceId);
    return {
      filename: file.filename,
      contentType: 'application/pdf',
      content: file.content,
    };
  }

  /** Statement → validated render input → PDF bytes + filename. */
  private async render(
    statement: AdminInvoiceStatement,
  ): Promise<InvoicePdfFile> {
    const issuer = this.issuerFromConfig();
    if (issuer === null) throw new InvoicePdfError('ISSUER_NOT_CONFIGURED');

    const inv = statement.invoice;
    // A DRAFT has no number and no legal force; an issued row without a
    // number would be a legacy anomaly — both are "nothing to download".
    if (
      inv.status === 'DRAFT' ||
      inv.number === null ||
      inv.issuedAt === null
    ) {
      throw new InvoicePdfError('NOT_ISSUED');
    }
    const dueAt = invoiceDueAt(inv.issuedAt);
    if (dueAt === null) throw new InvoicePdfError('NOT_ISSUED'); // unreachable

    const data: InvoicePdfData = {
      number: inv.number,
      // OVERDUE is still an issued (unpaid) document.
      status: inv.status === 'PAID' ? 'PAID' : 'ISSUED',
      period: inv.period,
      issuedAt: inv.issuedAt,
      dueAt,
      chain: {
        name: statement.chain.name,
        pib: statement.chain.pib,
        registrationNumber: statement.chain.registrationNumber,
      },
      issuer,
      vatMode: this.config.get('INVOICE_VAT_MODE', { infer: true }),
      lines: statement.lines,
      total: inv.total,
    };
    return {
      // `SO-17/2026` → `Faktura-SO-17-2026.pdf` (slash is not filename-safe).
      filename: `Faktura-${inv.number.replaceAll('/', '-')}.pdf`,
      content: await renderInvoicePdf(data),
    };
  }
}
