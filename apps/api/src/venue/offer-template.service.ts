import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type {
  BagCategoryLimitResponse,
  OfferTemplateCreateRequest,
  OfferTemplateLine,
  OfferTemplateResponse,
  OfferTemplateUpdateRequest,
} from '@so/contracts';
import { BAG_CATEGORIES, checkBagPrice, type BagCategory } from '@so/domain';
import type { DbExecutor } from '@so/db/client';
import {
  bagCategoryLimits,
  offerTemplateLines,
  offerTemplates,
  venues,
} from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, eq, inArray, or } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import type { StaffPrincipal } from '../auth/principal';
import { accessibleVenueIds } from '../staff/access';
import {
  OfferTemplateConflictError,
  OfferTemplateRangeError,
} from './offer-template.errors';

/** Ladder order (STANDARD, PREMIUM, GURMAN) — the one order every list uses. */
function byLadder(
  a: { category: BagCategory },
  b: { category: BagCategory },
): number {
  return (
    BAG_CATEGORIES.indexOf(a.category) - BAG_CATEGORIES.indexOf(b.category)
  );
}

@Injectable()
export class OfferTemplateService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OfferTemplateService.name);
  }

  /** The venue's override + its chain default (so the owner sees the effective config). */
  async listForVenue(
    venueId: string,
    principal: StaffPrincipal,
  ): Promise<OfferTemplateResponse[]> {
    const ids = await accessibleVenueIds(this.db, principal.userId);
    if (!ids.includes(venueId)) throw new NotFoundException();
    const [venue] = await this.db
      .select({ chainId: venues.chainId })
      .from(venues)
      .where(and(eq(venues.id, venueId), notDeleted(venues)));
    if (!venue) throw new NotFoundException();
    const rows = await this.db
      .select()
      .from(offerTemplates)
      .where(
        and(
          notDeleted(offerTemplates),
          or(
            eq(offerTemplates.venueId, venueId),
            eq(offerTemplates.chainId, venue.chainId),
          ),
        ),
      );
    const linesByTemplate = await this.fetchLines(rows.map((r) => r.id));
    return rows.map((row) => ({
      ...row,
      lines: linesByTemplate.get(row.id) ?? [],
    }));
  }

  /** The seeded platform price ranges, ladder-ordered — read-only data. */
  async listBagCategories(): Promise<BagCategoryLimitResponse[]> {
    const rows = await this.db
      .select()
      .from(bagCategoryLimits)
      .where(notDeleted(bagCategoryLimits));
    return rows
      .map((r) => ({
        category: r.category,
        minPrice: r.minPrice,
        maxPrice: r.maxPrice,
      }))
      .sort(byLadder);
  }

  async createVenueOverride(
    venueId: string,
    principal: StaffPrincipal,
    dto: OfferTemplateCreateRequest,
  ): Promise<OfferTemplateResponse> {
    const ids = await accessibleVenueIds(this.db, principal.userId);
    if (!ids.includes(venueId)) throw new NotFoundException();
    // `lines` is not a column — split it off the head insert.
    const { lines, ...head } = dto;
    return this.insertTemplate({ ...head, venueId, chainId: null }, lines);
  }

  async createChainDefault(
    chainId: string,
    principal: StaffPrincipal,
    dto: OfferTemplateCreateRequest,
  ): Promise<OfferTemplateResponse> {
    if (principal.role !== 'CHAIN_OWNER' || principal.chainId !== chainId)
      throw new NotFoundException();
    const { lines, ...head } = dto;
    return this.insertTemplate({ ...head, chainId, venueId: null }, lines);
  }

  async update(
    templateId: string,
    principal: StaffPrincipal,
    dto: OfferTemplateUpdateRequest,
  ): Promise<OfferTemplateResponse> {
    await this.assertScope(templateId, principal);
    const { lines, ...head } = dto;
    if (lines) {
      await this.validateLines(lines);
      // One tx: head update + full line replace — a refused replace (unique
      // race) must roll the head change back too.
      await this.db.transaction(async (tx) => {
        if (Object.keys(head).length > 0) {
          await tx
            .update(offerTemplates)
            .set(head)
            .where(
              and(
                eq(offerTemplates.id, templateId),
                notDeleted(offerTemplates),
              ),
            );
        }
        await this.replaceLines(tx, templateId, lines);
      });
    } else if (Object.keys(head).length > 0) {
      await this.db
        .update(offerTemplates)
        .set(head)
        .where(
          and(eq(offerTemplates.id, templateId), notDeleted(offerTemplates)),
        );
    }
    return this.getOne(templateId);
  }

  async remove(templateId: string, principal: StaffPrincipal): Promise<void> {
    await this.assertScope(templateId, principal);
    await this.db
      .update(offerTemplates)
      .set({ deletedAt: new Date() })
      .where(
        and(eq(offerTemplates.id, templateId), notDeleted(offerTemplates)),
      );
  }

  private async insertTemplate(
    values: typeof offerTemplates.$inferInsert,
    lines: readonly OfferTemplateLine[],
  ): Promise<OfferTemplateResponse> {
    await this.validateLines(lines);
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(offerTemplates)
        .values(values)
        .onConflictDoNothing()
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new OfferTemplateConflictError();
      }
      // Fresh template id + Zod-enforced unique categories → no conflict
      // possible here; a plain insert keeps the tx abortable only by bugs.
      await tx
        .insert(offerTemplateLines)
        .values(lines.map((l) => ({ ...l, templateId: row.id })));
      return { ...row, lines: [...lines].sort(byLadder) };
    });
  }

  private async getOne(templateId: string): Promise<OfferTemplateResponse> {
    const [row] = await this.db
      .select()
      .from(offerTemplates)
      .where(
        and(eq(offerTemplates.id, templateId), notDeleted(offerTemplates)),
      );
    if (!row) throw new NotFoundException();
    const linesByTemplate = await this.fetchLines([row.id]);
    return { ...row, lines: linesByTemplate.get(row.id) ?? [] };
  }

  /** Live lines for a set of templates, grouped and ladder-ordered — one query. */
  private async fetchLines(
    templateIds: readonly string[],
  ): Promise<Map<string, OfferTemplateLine[]>> {
    const grouped = new Map<string, OfferTemplateLine[]>();
    if (templateIds.length === 0) return grouped;
    const rows = await this.db
      .select()
      .from(offerTemplateLines)
      .where(
        and(
          inArray(offerTemplateLines.templateId, [...templateIds]),
          notDeleted(offerTemplateLines),
        ),
      );
    for (const row of rows) {
      const list = grouped.get(row.templateId) ?? [];
      list.push({
        category: row.category,
        bagCount: row.bagCount,
        price: row.price,
      });
      grouped.set(row.templateId, list);
    }
    for (const list of grouped.values()) list.sort(byLadder);
    return grouped;
  }

  /**
   * Every line price must fall inside its category's platform range
   * (bag_category_limits — seeded data). A missing limits row is a config
   * defect (the seed guarantees all three), never the venue's fault → 500.
   */
  private async validateLines(
    lines: readonly OfferTemplateLine[],
  ): Promise<void> {
    const limits = await this.db
      .select()
      .from(bagCategoryLimits)
      .where(notDeleted(bagCategoryLimits));
    const byCategory = new Map(limits.map((l) => [l.category, l]));
    for (const line of lines) {
      const limit = byCategory.get(line.category);
      if (!limit) {
        this.logger.error(
          { category: line.category },
          'bag_category_limits row missing — seed/config defect',
        );
        throw new InternalServerErrorException();
      }
      if (!checkBagPrice(line.price, limit).ok) {
        throw new OfferTemplateRangeError();
      }
    }
  }

  /**
   * Full replace (PATCH semantics for `lines`): update changed categories in
   * place, soft-delete dropped ones (history stays), insert new ones.
   * The insert uses onConflictDoNothing + explicit check: a raw 23505 would
   * abort the surrounding tx, so the unique race surfaces as the domain 409.
   */
  private async replaceLines(
    tx: DbExecutor,
    templateId: string,
    lines: readonly OfferTemplateLine[],
  ): Promise<void> {
    const current = await tx
      .select()
      .from(offerTemplateLines)
      .where(
        and(
          eq(offerTemplateLines.templateId, templateId),
          notDeleted(offerTemplateLines),
        ),
      );
    const currentByCategory = new Map(current.map((r) => [r.category, r]));
    const nextCategories = new Set(lines.map((l) => l.category));
    for (const row of current) {
      if (!nextCategories.has(row.category)) {
        await tx
          .update(offerTemplateLines)
          .set({ deletedAt: new Date() })
          .where(eq(offerTemplateLines.id, row.id));
      }
    }
    for (const line of lines) {
      const existing = currentByCategory.get(line.category);
      if (existing) {
        if (
          existing.bagCount !== line.bagCount ||
          existing.price !== line.price
        ) {
          await tx
            .update(offerTemplateLines)
            .set({ bagCount: line.bagCount, price: line.price })
            .where(eq(offerTemplateLines.id, existing.id));
        }
      } else {
        const inserted = await tx
          .insert(offerTemplateLines)
          .values({ ...line, templateId })
          .onConflictDoNothing()
          .returning();
        if (!inserted[0]) {
          // A concurrent PATCH landed the same category first.
          throw new OfferTemplateConflictError();
        }
      }
    }
  }

  /** A template is in scope if it's a venue override the caller can reach, or the caller's chain default. */
  private async assertScope(
    templateId: string,
    principal: StaffPrincipal,
  ): Promise<void> {
    const [tpl] = await this.db
      .select({
        venueId: offerTemplates.venueId,
        chainId: offerTemplates.chainId,
      })
      .from(offerTemplates)
      .where(
        and(eq(offerTemplates.id, templateId), notDeleted(offerTemplates)),
      );
    if (!tpl) throw new NotFoundException();
    if (tpl.venueId) {
      const ids = await accessibleVenueIds(this.db, principal.userId);
      if (!ids.includes(tpl.venueId)) throw new NotFoundException();
      return;
    }
    if (principal.role !== 'CHAIN_OWNER' || tpl.chainId !== principal.chainId)
      throw new NotFoundException();
  }
}
