import {
  SetMetadata,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { BuyerStatus, StaffContext, StaffRole } from '@so/domain';

export type { StaffRole } from '@so/domain';

export type PrincipalRole = StaffRole | 'BUYER';

export interface StaffPrincipal {
  readonly kind: 'STAFF';
  readonly userId: string;
  /**
   * The owning chain — set only for CHAIN_OWNER (whose scope IS a chain); `''`
   * for VENUE_OWNER/VENUE_STAFF, which scope by venue assignments instead. Read
   * it only on CHAIN_OWNER-gated routes; every other access decision goes through
   * `ctx` (the typed discriminated scope) and `canAccessVenue`, never this field.
   */
  readonly chainId: string;
  readonly role: StaffRole;
  readonly ctx: StaffContext;
}
export interface BuyerPrincipal {
  readonly kind: 'BUYER';
  readonly buyerId: string;
  readonly status: BuyerStatus;
}
export type Principal = StaffPrincipal | BuyerPrincipal;

export interface RequestWithPrincipal {
  principal?: Principal;
}

export const ROLES_KEY = 'roles';
/** Allowed principal roles for a route (RbacGuard enforces). */
export const Roles = (...roles: PrincipalRole[]) =>
  SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_d, ctx: ExecutionContext): StaffPrincipal => {
    const p = ctx.switchToHttp().getRequest<RequestWithPrincipal>().principal;
    if (!p || p.kind !== 'STAFF')
      throw new Error('CurrentUser used on a non-staff route');
    return p;
  },
);

export const CurrentBuyer = createParamDecorator(
  (_d, ctx: ExecutionContext): BuyerPrincipal => {
    const p = ctx.switchToHttp().getRequest<RequestWithPrincipal>().principal;
    if (!p || p.kind !== 'BUYER')
      throw new Error('CurrentBuyer used on a non-buyer route');
    return p;
  },
);
