import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminInvoiceItem,
  AdminInvoiceListQuery,
  AdminInvoiceListResponse,
  AdminInvoiceProjection,
  AdminInvoiceProjectionItem,
  AdminInvoiceProjectionQuery,
  AdminInvoiceStatement,
  InvoiceResponse,
} from '@so/contracts';
import { ConfigService } from '@nestjs/config';
import { invoiceDueAt } from '@so/domain';
import { billingItems, chains, invoices, users, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, asc, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import type { DbClient } from '../db/db.module';
import { DB_CLIENT } from '../db/db.module';
import { AuditService } from '../audit/audit.service';
import { billableVenuesFor } from '../billing/billable-venues';
import { InvoicePdfService } from '../billing/invoice-pdf.service';
import {
  billingAgg,
  InvoiceStatementService,
  openDisputeCountByChain,
  ZERO_AGG,
  type InvoiceAgg,
} from '../billing/invoice-statement.service';
import { InvoiceService } from '../billing/invoice.service';
import { EmailService } from '../infra/email/email.service';
import type { EmailAttachment } from '../infra/email/email.types';
import {
  BILINGUAL,
  renderEmail,
} from '../infra/email/templates/email-templates';
import { InvoiceAdminError } from './admin-invoice.errors';

@Injectable()
export class AdminInvoiceService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly invoices: InvoiceService,
    private readonly statements: InvoiceStatementService,
    private readonly pdf: InvoicePdfService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly config: ConfigService<Env, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AdminInvoiceService.name);
  }

  /**
   * Issue a DRAFT invoice (DRAFT → ISSUED) with atomic audit recording.
   * Idempotent: re-issuing an already-ISSUED invoice returns it without error
   * and writes no audit row — the guarded UPDATE's `updated` outcome (not a
   * racy pre-read) decides whether THIS call performed the transition.
   * Guard: the stored total is checked against the recompute before the
   * transition AND once more after the guarded UPDATE (row locked) — a
   * mismatch aborts with 409 INVOICE_TOTAL_MISMATCH (the guard never rewrites
   * money; the explicit recompute endpoint does). On a real transition the
   * chain owner is mailed post-commit, best-effort.
   */
  async issue(adminId: string, invoiceId: string): Promise<InvoiceResponse> {
    const now = new Date();
    const { inv, updated } = await this.db.transaction(async (tx) => {
      // Pre-read for the guard only — "did it transition" is NEVER derived
      // from it (two racing calls would both see DRAFT and double-audit).
      const [before] = await tx
        .select({
          status: invoices.status,
          chainId: invoices.chainId,
          period: invoices.period,
          total: invoices.total,
        })
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), notDeleted(invoices)));
      // The guard runs only for a real DRAFT→ISSUED attempt — an idempotent
      // re-issue (already ISSUED) and the 404/409 paths fall through to
      // markIssued, which owns those outcomes.
      if (before?.status === 'DRAFT') {
        const recomputed = await this.invoices.recomputeTotal(
          before.chainId,
          before.period,
          tx,
        );
        if (recomputed !== before.total) {
          this.logger.warn(
            {
              action: 'INVOICE_ISSUE_BLOCKED',
              targetId: invoiceId,
              stored: before.total,
              recomputed,
            },
            'invoice issue blocked — stored total does not match the recompute',
          );
          throw new InvoiceAdminError('TOTAL_MISMATCH');
        }
      }
      const { row: inv, updated } = await this.invoices.markIssued(
        invoiceId,
        now,
        tx,
      );
      // Side effects key off `updated` — the guarded UPDATE proved THIS call
      // performed DRAFT→ISSUED (and now holds the row lock).
      if (updated) {
        // Re-run the guard post-UPDATE: a billing item committed between
        // the pre-check and the UPDATE aborts here (rollback keeps the invoice
        // DRAFT). Residual bound: an item committed after THIS re-check but
        // before commit can still stale the total — accepted, self-evident
        // via the statement's control.matches.
        const recomputed = await this.invoices.recomputeTotal(
          inv.chainId,
          inv.period,
          tx,
        );
        if (recomputed !== inv.total) {
          this.logger.warn(
            {
              action: 'INVOICE_ISSUE_BLOCKED',
              targetId: invoiceId,
              stored: inv.total,
              recomputed,
            },
            'invoice issue blocked — total went stale during the transition',
          );
          throw new InvoiceAdminError('TOTAL_MISMATCH');
        }
        await this.audit.record(tx, {
          actorUserId: adminId,
          action: 'INVOICE_ISSUE',
          targetType: 'invoice',
          targetId: invoiceId,
        });
      }
      return { inv, updated };
    });
    // Log only the real transition, mirroring the audit row (skip idempotent no-ops).
    if (updated) {
      this.logger.info(
        { action: 'INVOICE_ISSUE', actorUserId: adminId, targetId: invoiceId },
        'invoice issued',
      );
      // Post-commit, best-effort — a mail hiccup never undoes an issue.
      await this.sendIssuedMail(inv);
    }
    return inv;
  }

  /**
   * Mark an ISSUED invoice as paid (ISSUED → PAID) with atomic audit recording.
   * Idempotent: re-marking an already-PAID invoice returns it without error
   * and writes no audit row — the guarded UPDATE's `updated` outcome (not a
   * racy pre-read) decides whether THIS call performed the transition.
   */
  async markPaid(adminId: string, invoiceId: string): Promise<InvoiceResponse> {
    const now = new Date();
    const { inv, updated } = await this.db.transaction(async (tx) => {
      const { row: inv, updated } = await this.invoices.markPaid(
        invoiceId,
        now,
        tx,
      );
      // Only audit when THIS call moved the row (not an idempotent no-op).
      if (updated) {
        await this.audit.record(tx, {
          actorUserId: adminId,
          action: 'INVOICE_MARK_PAID',
          targetType: 'invoice',
          targetId: invoiceId,
        });
      }
      return { inv, updated };
    });
    if (updated) {
      this.logger.info(
        {
          action: 'INVOICE_MARK_PAID',
          actorUserId: adminId,
          targetId: invoiceId,
        },
        'invoice marked paid',
      );
    }
    return inv;
  }

  /**
   * Notify the chain's first live owner (owner-lookup precedent) that
   * an invoice was issued. Skipped with a warn when the chain has no owner;
   * a send failure is swallowed (EmailService already logged it).
   *
   * The mail carries the invoice PDF. The attachment is best-effort in
   * BOTH directions — incomplete issuer config → warn + no attachment (dev),
   * a generation crash → error + no attachment. The issue NEVER fails, and
   * the mail still goes out.
   */
  private async sendIssuedMail(inv: {
    id: string;
    chainId: string;
    period: string;
    total: number;
    issuedAt: Date | null;
  }): Promise<void> {
    try {
      // The chain's dedicated billing recipient wins; otherwise the
      // first live CHAIN_OWNER's login email (the historical behavior).
      const [chain] = await this.db
        .select({ billingEmail: chains.billingEmail })
        .from(chains)
        .where(and(eq(chains.id, inv.chainId), notDeleted(chains)));
      const [owner] = await this.db
        .select({ email: users.email })
        .from(users)
        .where(
          and(
            eq(users.chainId, inv.chainId),
            eq(users.role, 'CHAIN_OWNER'),
            notDeleted(users),
          ),
        )
        .orderBy(asc(users.createdAt))
        .limit(1);
      const recipient = chain?.billingEmail ?? owner?.email ?? null;
      if (!recipient) {
        this.logger.warn(
          { action: 'INVOICE_MAIL_SKIPPED', targetId: inv.id },
          'invoice-issued mail skipped — no billing e-mail and no live owner',
        );
        return;
      }
      const dueAt = invoiceDueAt(inv.issuedAt);
      if (dueAt === null) return; // unreachable post-issue; type narrowing
      const base = this.config.get('WEB_BASE_URL', { infer: true });
      const panelUrl = `${base}/venue/reports/finance`;
      // The PDF — never a reason for the mail (or the issue) to fail:
      // incomplete issuer config warns inside attachmentFor; a generation
      // crash logs error here. Either way the mail goes out without it.
      let attachments: EmailAttachment[] | undefined;
      try {
        const attachment = await this.pdf.attachmentFor(inv.id);
        if (attachment !== null) attachments = [attachment];
      } catch (error) {
        this.logger.error(
          { action: 'INVOICE_PDF_FAILED', targetId: inv.id, err: error },
          'invoice PDF generation failed — issue mail goes without it',
        );
      }
      // Owner language is unknown (staff accounts store none) → bilingual.
      await this.email.send({
        to: recipient,
        ...(attachments === undefined ? {} : { attachments }),
        ...renderEmail(
          {
            kind: 'INVOICE_ISSUED',
            period: inv.period,
            total: inv.total,
            dueAt,
            panelUrl,
          },
          BILINGUAL,
          base,
        ),
      });
    } catch {
      // EmailService already logged the failure (masked recipient, latency).
      this.logger.warn(
        { action: 'INVOICE_MAIL_FAILED', targetId: inv.id },
        'invoice-issued mail failed — issue stands',
      );
    }
  }

  /**
   * PATCH /admin/invoices/:id/recompute — re-sync a DRAFT invoice's stored
   * total with the recompute (guarded setWhere status='DRAFT'). Idempotent:
   * an unchanged total still returns 200 and writes NO audit row (mirroring
   * the only-on-transition pattern); a real change audits {before, after}.
   * ISSUED/PAID → 409 INVOICE_NOT_DRAFT (issued history is frozen).
   */
  async recompute(
    adminId: string,
    invoiceId: string,
  ): Promise<AdminInvoiceItem> {
    const changed = await this.db.transaction(async (tx) => {
      const [before] = await tx
        .select({
          status: invoices.status,
          chainId: invoices.chainId,
          period: invoices.period,
          total: invoices.total,
        })
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), notDeleted(invoices)));
      if (!before) throw new NotFoundException();
      if (before.status !== 'DRAFT') throw new InvoiceAdminError('NOT_DRAFT');

      const recomputed = await this.invoices.recomputeTotal(
        before.chainId,
        before.period,
        tx,
      );
      if (recomputed === before.total) return false; // idempotent no-op

      const [updated] = await tx
        .update(invoices)
        .set({ total: recomputed })
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.status, 'DRAFT'),
            notDeleted(invoices),
          ),
        )
        .returning({ id: invoices.id });
      // The guarded UPDATE lost a race away from DRAFT — same conflict.
      if (!updated) throw new InvoiceAdminError('NOT_DRAFT');

      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'INVOICE_RECOMPUTE',
        targetType: 'invoice',
        targetId: invoiceId,
        payload: { before: before.total, after: recomputed },
      });
      return true;
    });
    if (changed) {
      this.logger.info(
        {
          action: 'INVOICE_RECOMPUTE',
          actorUserId: adminId,
          targetId: invoiceId,
        },
        'invoice total recomputed',
      );
    }
    // The enriched row the list shows — the statement already assembles it.
    return (await this.statement(invoiceId)).invoice;
  }

  /**
   * GET /admin/invoices: the filtered page enriched with
   * per-type sums, plus a sums row over the WHOLE filtered set (the „Ukupno"
   * line) and statusCounts for the pills (scoped to period/chain filters but
   * never to the status filter — the other tabs must keep their numbers).
   * One set-based aggregate pass over billing_items per request — no N+1.
   */
  async list(query: AdminInvoiceListQuery): Promise<AdminInvoiceListResponse> {
    // Pill scope: period/chain narrow the world; status only narrows the page.
    const pillConditions: SQL[] = [notDeleted(invoices)];
    if (query.period !== undefined) {
      pillConditions.push(eq(invoices.period, query.period));
    }
    if (query.chainId !== undefined) {
      pillConditions.push(eq(invoices.chainId, query.chainId));
    }
    const filteredConditions = [...pillConditions];
    if (query.status !== undefined) {
      filteredConditions.push(eq(invoices.status, query.status));
    }
    const where = and(...filteredConditions);

    const rows = await this.db
      .select({
        id: invoices.id,
        chainId: invoices.chainId,
        chainName: chains.name,
        period: invoices.period,
        total: invoices.total,
        status: invoices.status,
        number: invoices.number,
        issuedAt: invoices.issuedAt,
        paidAt: invoices.paidAt,
      })
      .from(invoices)
      .innerJoin(chains, eq(invoices.chainId, chains.id))
      .where(where)
      // Newest period first, then a stable alphabetical/id order inside it.
      .orderBy(desc(invoices.period), asc(chains.name), asc(invoices.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const [counted] = await this.db
      .select({
        count: count(),
        totalSum: sql<number>`coalesce(sum(${invoices.total}), 0)::int`,
      })
      .from(invoices)
      .where(where);

    const statusRows = await this.db
      .select({ status: invoices.status, count: count() })
      .from(invoices)
      .where(and(...pillConditions))
      .groupBy(invoices.status);
    const statusCounts = { DRAFT: 0, ISSUED: 0, PAID: 0 };
    for (const row of statusRows) {
      switch (row.status) {
        case 'DRAFT':
        case 'ISSUED':
        case 'PAID':
          statusCounts[row.status] = row.count;
          break;
        case 'OVERDUE':
          // Deliberately no OVERDUE pill in this view (nothing sets the status
          // yet). OVERDUE rows still count into the envelope `total`, which
          // backs the client's „Sve" pill — they are never silently lost.
          break;
        default: {
          // Exhaustive: a new InvoiceStatus must be handled here explicitly.
          const exhaustive: never = row.status;
          throw new Error(`unhandled invoice status ${String(exhaustive)}`);
        }
      }
    }

    // One aggregate pass over the FILTERED set: billing_items joined through
    // venues to the invoice's chain+period, grouped per invoice. Venue
    // liveness is deliberately NOT filtered here — the money must aggregate
    // the same rows the generation sum uses. A correction (buyer-win
    // dispute) counts as a collected bag, so bagCount includes both types.
    const aggRows = await this.db
      .select({
        invoiceId: invoices.id,
        bagCount: billingAgg.bagCount(),
        feeSum: billingAgg.feeSum(),
        baseSum: billingAgg.baseSum(),
        correctionSum: billingAgg.correctionSum(),
      })
      .from(invoices)
      .innerJoin(venues, eq(venues.chainId, invoices.chainId))
      .innerJoin(
        billingItems,
        and(
          eq(billingItems.venueId, venues.id),
          eq(billingItems.period, invoices.period),
          notDeleted(billingItems),
        ),
      )
      .where(where)
      .groupBy(invoices.id);
    const aggByInvoice = new Map<string, InvoiceAgg>(
      aggRows.map((row) => [row.invoiceId, row]),
    );

    // Live venues per page chain — the „lokala" column, counted at read time.
    const chainIds = [...new Set(rows.map((row) => row.chainId))];
    const venueRows =
      chainIds.length === 0
        ? []
        : await this.db
            .select({ chainId: venues.chainId, count: count() })
            .from(venues)
            .where(and(inArray(venues.chainId, chainIds), notDeleted(venues)))
            .groupBy(venues.chainId);
    const venueCountByChain = new Map(
      venueRows.map((row) => [row.chainId, row.count]),
    );
    // The issue-dialog reminder to resolve disputes before invoicing.
    const openDisputesByChain = await openDisputeCountByChain(
      this.db,
      chainIds,
    );

    const sums = aggRows.reduce(
      (acc, row) => ({
        bagCount: acc.bagCount + row.bagCount,
        feeSum: acc.feeSum + row.feeSum,
        baseSum: acc.baseSum + row.baseSum,
        correctionSum: acc.correctionSum + row.correctionSum,
      }),
      ZERO_AGG,
    );

    return {
      items: rows.map((row): AdminInvoiceItem => {
        const agg = aggByInvoice.get(row.id) ?? ZERO_AGG;
        return {
          id: row.id,
          chainId: row.chainId,
          chainName: row.chainName,
          venueCount: venueCountByChain.get(row.chainId) ?? 0,
          period: row.period,
          bagCount: agg.bagCount,
          feeSum: agg.feeSum,
          baseSum: agg.baseSum,
          correctionSum: agg.correctionSum,
          total: row.total,
          status: row.status,
          number: row.number,
          issuedAt: row.issuedAt,
          paidAt: row.paidAt,
          // Payment terms are server data — the domain helper, never client math.
          dueAt: invoiceDueAt(row.issuedAt),
          openDisputeCount: openDisputesByChain.get(row.chainId) ?? 0,
        };
      }),
      total: counted?.count ?? 0,
      page: query.page,
      pageSize: query.pageSize,
      sums: { ...sums, totalSum: counted?.totalSum ?? 0 },
      statusCounts,
    };
  }

  /**
   * GET /admin/invoices/projection: the LIVE per-chain projection
   * for a period — how much money to expect. A pure read, never an
   * invoice: booked bag fees + corrections aggregate through the SAME FILTER
   * definitions as the list; `projectedBaseSum` sums the monthly fee over the
   * Billable venue set through the SAME shared helper the generation uses
   * (billable-venues.ts), with effective-dated pricing resolved for the period.
   * Chains with ≥1 billable venue OR ≥1 booked item are included; soft-deleted
   * chains are not.
   */
  async projection(
    query: AdminInvoiceProjectionQuery,
    now: Date = new Date(),
  ): Promise<AdminInvoiceProjection> {
    const { period } = query;

    // Booked aggregates per chain. Venue liveness is deliberately NOT filtered
    // (list() precedent): the money must aggregate the same rows the
    // generation sum will use when the period locks.
    const aggRows = await this.db
      .select({
        chainId: venues.chainId,
        bagCount: billingAgg.bagCount(),
        feeSum: billingAgg.feeSum(),
        correctionSum: billingAgg.correctionSum(),
      })
      .from(billingItems)
      .innerJoin(venues, eq(billingItems.venueId, venues.id))
      .where(and(eq(billingItems.period, period), notDeleted(billingItems)))
      .groupBy(venues.chainId);
    const aggByChain = new Map(aggRows.map((row) => [row.chainId, row]));

    // The billable set with resolved fees — grouped per chain.
    const billable = await billableVenuesFor(this.db, period);
    const baseByChain = new Map<
      string,
      { venueCount: number; projectedBaseSum: number }
    >();
    for (const venue of billable) {
      const bucket = baseByChain.get(venue.chainId) ?? {
        venueCount: 0,
        projectedBaseSum: 0,
      };
      bucket.venueCount += 1;
      bucket.projectedBaseSum += venue.monthlyFee;
      baseByChain.set(venue.chainId, bucket);
    }

    // Included chains: booked items OR billable venues; soft-deleted excluded
    // (the name lookup filters them, which drops their rows entirely).
    const chainIds = [
      ...new Set([...aggByChain.keys(), ...baseByChain.keys()]),
    ];
    const chainRows =
      chainIds.length === 0
        ? []
        : await this.db
            .select({ id: chains.id, name: chains.name })
            .from(chains)
            .where(and(inArray(chains.id, chainIds), notDeleted(chains)))
            .orderBy(asc(chains.name), asc(chains.id));

    const items = chainRows.map((chain): AdminInvoiceProjectionItem => {
      const agg = aggByChain.get(chain.id);
      const base = baseByChain.get(chain.id);
      const feeSum = agg?.feeSum ?? 0;
      const correctionSum = agg?.correctionSum ?? 0;
      const projectedBaseSum = base?.projectedBaseSum ?? 0;
      return {
        chainId: chain.id,
        chainName: chain.name,
        venueCount: base?.venueCount ?? 0,
        bagCount: agg?.bagCount ?? 0,
        feeSum,
        projectedBaseSum,
        correctionSum,
        projectedTotal: feeSum + projectedBaseSum + correctionSum,
      };
    });

    const sums = items.reduce(
      (acc, item) => ({
        bagCount: acc.bagCount + item.bagCount,
        feeSum: acc.feeSum + item.feeSum,
        projectedBaseSum: acc.projectedBaseSum + item.projectedBaseSum,
        correctionSum: acc.correctionSum + item.correctionSum,
        projectedTotal: acc.projectedTotal + item.projectedTotal,
      }),
      {
        bagCount: 0,
        feeSum: 0,
        projectedBaseSum: 0,
        correctionSum: 0,
        projectedTotal: 0,
      },
    );

    return { period, items, sums, computedAt: now };
  }

  /**
   * GET /admin/invoices/:id/statement — the chain-scoped projection: items
   * grouped into BAGS-per-venue / one MONTHLY row / one CORRECTION row per
   * reversal (with the SP- dispute code where the reservation link survives),
   * plus the control block re-running the SAME sum the generation uses.
   * Assembled by the shared billing InvoiceStatementService — the PDF
   * generator and the owner download read the SAME projection.
   */
  async statement(
    invoiceId: string,
    now: Date = new Date(),
  ): Promise<AdminInvoiceStatement> {
    return this.statements.statement(invoiceId, now);
  }

  /**
   * GET /admin/invoices/:id/pdf — the issued document as a downloadable PDF
   * (409 INVOICE_NOT_ISSUED for a DRAFT — a draft is not a document).
   */
  async statementPdf(invoiceId: string) {
    return this.pdf.adminPdf(invoiceId);
  }
}
