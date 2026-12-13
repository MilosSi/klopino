import { Inject, Injectable } from '@nestjs/common';
import type { ChainCreateRequest, ChainFeeModelFields } from '@so/contracts';
import { billingPeriodOf } from '@so/domain';
import { chainPricing, chains, users } from '@so/db/schema';
import { notDeleted } from '@so/db/soft-delete';
import { and, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { PasswordService } from '../auth/password.service';
import { DB_CLIENT, type DbClient } from '../db/db.module';
import { OnboardingConflictError } from './chain-onboarding.errors';

export interface OnboardingResult {
  /** The chain row + its opening fee model (the response's pricing fields). */
  readonly chain: Omit<typeof chains.$inferSelect, 'bagFee'> &
    ChainFeeModelFields;
  readonly owner: typeof users.$inferSelect;
}

/**
 * Chain onboarding (invite flow): create a chain and its
 * first CHAIN_OWNER in ONE transaction — either insert failing rolls back both,
 * so the DB never holds an orphan chain with no owner (or an owner with no
 * chain). ADMIN-only (enforced by the controller).
 *
 * The owner is created WITHOUT a usable password (`passwordSetAt` NULL): the
 * stored hash is the argon2id of a random 32-byte secret that is discarded
 * immediately, so no credential can ever match it. The owner logs in only
 * after completing the mailed set-password link (token machinery) and
 * then adds its own venues. Prices are set on creation and also open the chain_pricing history
 * (effective from the creation period).
 */
@Injectable()
export class ChainOnboardingService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: DbClient,
    private readonly passwords: PasswordService,
    private readonly passwordReset: PasswordResetService,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChainOnboardingService.name);
  }

  async create(
    adminId: string,
    dto: ChainCreateRequest,
    now: Date = new Date(),
  ): Promise<OnboardingResult> {
    // Pre-check uniqueness OUTSIDE the tx: a 23505 inside a tx aborts the whole
    // transaction, so we surface a precise 409 first and keep the atomic insert
    // clean. (Partial-unique on pib/email WHERE deleted_at IS NULL is the final
    // backstop against a race — that would surface as a 500, acceptably rare.)
    const [pibClash] = await this.db
      .select({ id: chains.id })
      .from(chains)
      .where(and(eq(chains.pib, dto.pib), notDeleted(chains)));
    if (pibClash) throw new OnboardingConflictError('PIB_TAKEN');

    const [emailClash] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, dto.firstOwner.email), notDeleted(users)));
    if (emailClash) throw new OnboardingConflictError('EMAIL_TAKEN');

    // Unusable password: hash a random secret and forget it. users.passwordHash
    // is NOT NULL, and login argon2-verifies against this hash — with the raw
    // secret discarded, no input can ever verify until the invite is completed.
    const passwordHash = await this.passwords.hash(
      randomBytes(32).toString('base64url'),
    );

    const result = await this.db.transaction(async (tx) => {
      const [chain] = await tx
        .insert(chains)
        .values({
          name: dto.name,
          pib: dto.pib,
          registrationNumber: dto.registrationNumber,
          logoUrl: dto.logoUrl ?? null,
          contactEmail: dto.contactEmail ?? null,
          contactPhone: dto.contactPhone ?? null,
          billingEmail: dto.billingEmail ?? null,
          // The legacy columns stay a FIXED fallback — a PERCENT chain
          // leaves the column default; pricing truth lives in chain_pricing.
          ...(dto.feeModel === 'FIXED' && dto.bagFee !== null
            ? { bagFee: dto.bagFee }
            : {}),
          monthlyFeePerVenue: dto.monthlyFeePerVenue,
          // Trial config chosen at creation; Zod defaults filled
          // in the DTO mirror the column defaults.
          trialDays: dto.trialDays,
          trialStartMode: dto.trialStartMode,
          trialUntil: dto.trialUntil,
        })
        .returning();
      if (!chain) throw new Error('chain insert returned no row');
      const feeModelFields: ChainFeeModelFields = {
        feeModel: dto.feeModel,
        bagFee: dto.bagFee,
        bagFeePercentBp: dto.bagFeePercentBp,
      };

      // Open the effective-dated pricing history at the creation period, so
      // billing resolution never needs the legacy-columns fallback for new
      // chains (mirrors the migration backfill for pre-existing ones).
      await tx.insert(chainPricing).values({
        chainId: chain.id,
        ...feeModelFields,
        monthlyFeePerVenue: dto.monthlyFeePerVenue,
        validFromPeriod: billingPeriodOf(now),
        createdBy: adminId,
      });

      const [owner] = await tx
        .insert(users)
        .values({
          chainId: chain.id,
          email: dto.firstOwner.email,
          name: dto.firstOwner.name,
          role: 'CHAIN_OWNER',
          passwordHash,
          // NULL until the owner completes the invite — the resend-invite
          // endpoint keys off this.
          passwordSetAt: null,
        })
        .returning();
      if (!owner) throw new Error('owner insert returned no row');

      await this.audit.record(tx, {
        actorUserId: adminId,
        action: 'CHAIN_CREATE',
        targetType: 'chain',
        targetId: chain.id,
        // Creation-time trial config, one hop away instead of reconstructed
        // from the row / the first CHAIN_TRIAL_CHANGE audit entry.
        payload: {
          trialDays: dto.trialDays,
          trialStartMode: dto.trialStartMode,
          trialUntil: dto.trialUntil,
        },
      });

      return { chain: { ...chain, ...feeModelFields }, owner };
    });

    // Invite email AFTER commit: a mail hiccup must not roll back the chain —
    // the admin can always „Pošalji ponovo poziv" from the owner card.
    try {
      await this.passwordReset.issueFor(result.owner.id, result.owner.email, {
        template: 'CHAIN_INVITE',
        chainName: result.chain.name,
      });
    } catch {
      this.logger.warn(
        { action: 'CHAIN_INVITE_SEND_FAILED', targetId: result.chain.id },
        'invite email failed — resend available from the owner card',
      );
    }

    this.logger.info(
      {
        action: 'CHAIN_CREATE',
        actorUserId: adminId,
        targetId: result.chain.id,
      },
      'chain onboarded',
    );
    return result;
  }
}
