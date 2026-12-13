import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { VenueFollowResponse } from '@so/contracts';
import { chains, offerTemplates, venueFollows, venues } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { resolveEffectiveTemplate } from '@so/domain';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { StorageService } from '../infra/storage/storage.service';
import { safeError } from '../infra/safe-error';

@Injectable()
export class FollowService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FollowService.name);
  }

  /** Follow a venue (favorites). Idempotent: refollowing is a no-op. */
  async follow(buyerId: string, venueId: string): Promise<void> {
    const [venue] = await this.db
      .select({ id: venues.id })
      .from(venues)
      .where(and(eq(venues.id, venueId), notDeleted(venues)));
    if (!venue) throw new NotFoundException();
    // The partial unique (buyer, venue) WHERE deleted_at IS NULL makes the
    // insert race-safe; conflict = already following = success.
    await this.db
      .insert(venueFollows)
      .values({ buyerId, venueId })
      .onConflictDoNothing();
  }

  /** Unfollow = soft delete of the live row; buyer-scoped, no-op when absent. */
  async unfollow(buyerId: string, venueId: string): Promise<void> {
    await this.db
      .update(venueFollows)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(venueFollows.buyerId, buyerId),
          eq(venueFollows.venueId, venueId),
          isNull(venueFollows.deletedAt),
        ),
      );
  }

  /** The buyer's „Pratiš" list, newest follow first, with the card visual. */
  async listMine(buyerId: string): Promise<VenueFollowResponse[]> {
    const rows = await this.db
      .select({
        venueId: venues.id,
        name: venues.name,
        address: venues.address,
        type: venues.type,
        chainId: venues.chainId,
        usesChainDefault: venues.usesChainDefault,
        logoKey: chains.logoKey,
      })
      .from(venueFollows)
      .innerJoin(venues, eq(venueFollows.venueId, venues.id))
      .innerJoin(chains, eq(venues.chainId, chains.id))
      .where(
        and(
          eq(venueFollows.buyerId, buyerId),
          isNull(venueFollows.deletedAt),
          notDeleted(venues),
        ),
      )
      .orderBy(desc(venueFollows.createdAt));

    // "Ponude obično oko 17h": each venue's EFFECTIVE template (venue override
    // vs chain default) carries publishTimeLocal — one grouped query for
    // all followed venues, never per-row.
    const publishTimeByVenue = new Map<string, string>();
    if (rows.length > 0) {
      const venueIds = rows.map((row) => row.venueId);
      const chainIds = [...new Set(rows.map((row) => row.chainId))];
      // Scheduling fields ONLY: this read consumes publishTimeLocal
      // and the DOMAIN resolveEffectiveTemplate (generic — the narrowed row
      // passes through) stays the single owner of the override-vs-default
      // rule. What the venue sells lives in offer_template_lines, not here.
      const templates = await this.db
        .select({
          venueId: offerTemplates.venueId,
          chainId: offerTemplates.chainId,
          daysOfWeek: offerTemplates.daysOfWeek,
          windowStartLocal: offerTemplates.windowStartLocal,
          windowEndLocal: offerTemplates.windowEndLocal,
          publishTimeLocal: offerTemplates.publishTimeLocal,
          publishMode: offerTemplates.publishMode,
        })
        .from(offerTemplates)
        .where(
          and(
            notDeleted(offerTemplates),
            or(
              inArray(offerTemplates.venueId, venueIds),
              inArray(offerTemplates.chainId, chainIds),
            ),
          ),
        );
      for (const row of rows) {
        const chainDefault =
          templates.find(
            (template) =>
              template.venueId === null && template.chainId === row.chainId,
          ) ?? null;
        const override =
          templates.find((template) => template.venueId === row.venueId) ??
          null;
        const effective = chainDefault
          ? resolveEffectiveTemplate(
              chainDefault,
              override,
              row.usesChainDefault,
            )
          : override;
        if (effective) {
          publishTimeByVenue.set(row.venueId, effective.publishTimeLocal);
        }
      }
    }

    // Presign each DISTINCT chain logo once; a presign failure falls back to
    // the type glyph, never a 500 (same contract as the offer cards).
    const logoUrls = new Map<string, string | null>();
    for (const key of new Set(
      rows.flatMap((row) => (row.logoKey ? [row.logoKey] : [])),
    )) {
      try {
        logoUrls.set(key, (await this.storage.getDownloadUrl(key)).url);
      } catch (error) {
        this.logger.error(
          { op: 'logoPresign', key, error: safeError(error) },
          'chain logo presign failed — follow row falls back to the type glyph',
        );
        logoUrls.set(key, null);
      }
    }
    return rows.map(({ logoKey, chainId, usesChainDefault, ...rest }) => {
      void chainId;
      void usesChainDefault;
      return {
        ...rest,
        logoUrl: logoKey ? (logoUrls.get(logoKey) ?? null) : null,
        usualPublishTime: publishTimeByVenue.get(rest.venueId) ?? null,
      };
    });
  }
}
