import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ChainSettingsResponse,
  ChainSettingsUpdateRequest,
  UploadTargetResponse,
} from '@so/contracts';
import { chains } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { billingPeriodOf, type FeeModel } from '@so/domain';
import { and, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { resolveChainPricing } from '../billing/chain-pricing';
import type { StaffPrincipal } from '../auth/principal';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { StorageService } from '../infra/storage/storage.service';
import {
  CHAIN_LOGO_CONSTRAINTS,
  deleteChainLogoObject,
  presignChainLogo,
} from './chain-logo';

/**
 * Owner-facing chain settings: name, public contacts, logo. Prices are
 * read in the response but changed ONLY by the Klopino team — the
 * update schema cannot express them. Ownership is enforced in the query
 * (WHERE id = ? AND …); a foreign chain yields 404, never 403 (no existence
 * leaks). Logo objects never orphan: the superseded key is deleted after the
 * commit, a failed verification cleans its own upload.
 */
@Injectable()
export class ChainSettingsService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChainSettingsService.name);
  }

  async get(
    actor: StaffPrincipal,
    chainId: string,
  ): Promise<ChainSettingsResponse> {
    const row = await this.loadOwnChain(actor, chainId);
    return this.toResponse(row);
  }

  async update(
    actor: StaffPrincipal,
    chainId: string,
    dto: ChainSettingsUpdateRequest,
  ): Promise<ChainSettingsResponse> {
    const current = await this.loadOwnChain(actor, chainId);

    const changes: Partial<{
      name: string;
      contactEmail: string | null;
      contactPhone: string | null;
      logoKey: string | null;
    }> = {};
    if (dto.name !== undefined && dto.name !== current.name) {
      changes.name = dto.name;
    }
    if (
      dto.contactEmail !== undefined &&
      dto.contactEmail !== current.contactEmail
    ) {
      changes.contactEmail = dto.contactEmail;
    }
    if (
      dto.contactPhone !== undefined &&
      dto.contactPhone !== current.contactPhone
    ) {
      changes.contactPhone = dto.contactPhone;
    }
    const logoChanged =
      dto.logoKey !== undefined && dto.logoKey !== current.logoKey;
    if (logoChanged) {
      if (dto.logoKey != null) {
        await this.storage.verifyUpload(
          dto.logoKey,
          CHAIN_LOGO_CONSTRAINTS,
          chainId,
        );
      }
      changes.logoKey = dto.logoKey ?? null;
    }

    if (Object.keys(changes).length > 0) {
      await this.db.transaction(async (tx) => {
        await tx
          .update(chains)
          .set(changes)
          .where(and(eq(chains.id, chainId), notDeleted(chains)));
        await this.audit.record(tx, {
          actorUserId: actor.userId,
          action: 'CHAIN_UPDATE',
          targetType: 'chain',
          targetId: chainId,
          payload: { fields: Object.keys(changes) },
        });
      });
      // No orphans: the replaced/cleared logo goes away AFTER the commit.
      if (logoChanged && current.logoKey) {
        await deleteChainLogoObject(
          this.storage,
          this.logger,
          current.logoKey,
          chainId,
        );
      }
      this.logger.info(
        { action: 'CHAIN_UPDATE', actorUserId: actor.userId, chainId },
        'chain settings updated',
      );
    }

    const fresh = await this.loadOwnChain(actor, chainId);
    return this.toResponse(fresh);
  }

  /** Presigned upload target for the chain logo (owner only, own chain). */
  async requestLogoUploadUrl(
    actor: StaffPrincipal,
    chainId: string,
    dto: { contentType: string; ext: string },
  ): Promise<UploadTargetResponse> {
    await this.loadOwnChain(actor, chainId);
    return this.storage.createUploadTarget(
      dto,
      CHAIN_LOGO_CONSTRAINTS,
      chainId,
    );
  }

  private async loadOwnChain(actor: StaffPrincipal, chainId: string) {
    // Ownership in the query itself: the session chain must BE the target.
    if (actor.chainId !== chainId) throw new NotFoundException();
    const [row] = await this.db
      .select({
        id: chains.id,
        name: chains.name,
        pib: chains.pib,
        contactEmail: chains.contactEmail,
        contactPhone: chains.contactPhone,
        logoKey: chains.logoKey,
        bagFee: chains.bagFee,
        monthlyFeePerVenue: chains.monthlyFeePerVenue,
      })
      .from(chains)
      .where(and(eq(chains.id, chainId), notDeleted(chains)));
    if (!row) throw new NotFoundException();
    // Effective-dated: what the chain is billed THIS period (pricing rows
    // win over the legacy columns once a change rolls in).
    const pricing = await resolveChainPricing(
      this.db,
      chainId,
      billingPeriodOf(new Date()),
    );
    return {
      ...row,
      feeModel: pricing.feeModel,
      bagFee: pricing.bagFee,
      bagFeePercentBp: pricing.bagFeePercentBp,
      monthlyFeePerVenue: pricing.monthlyFeePerVenue,
    };
  }

  private async toResponse(row: {
    id: string;
    name: string;
    pib: string;
    contactEmail: string | null;
    contactPhone: string | null;
    logoKey: string | null;
    feeModel: FeeModel;
    bagFee: number | null;
    bagFeePercentBp: number | null;
    monthlyFeePerVenue: number;
  }): Promise<ChainSettingsResponse> {
    const { logoKey, ...rest } = row;
    return {
      ...rest,
      logoUrl: await presignChainLogo(
        this.storage,
        this.logger,
        logoKey,
        row.id,
      ),
    };
  }
}
