import type { DisputeStatus } from './enums';

/**
 * Short human reference for a dispute ("SP-AB3F") — derived from the UUID
 * tail, so references stay non-enumerable (CLAUDE.md: no sequential ids).
 * Single source for every surface (API payloads, push refs, admin UI).
 */
export function disputeDisplayCode(disputeId: string): string {
  return `SP-${disputeId.slice(-4).toUpperCase()}`;
}

/**
 * PROVEN false no-shows — disputes resolved in the buyer's favour, whether by
 * the swipe auto-resolve or an admin decision. This is the contractual counter
 * (2 proven false no-shows ⇒ termination), shared by the anti-fraud Pregled
 * and the dispute detail so the two screens can never disagree.
 */
/** Proven false no-shows after which the venue contract can be terminated. */
export const TERMINATION_PROVEN_FALSE_DISPUTES = 2;

export const PROVEN_FALSE_DISPUTE_STATUSES = [
  'AUTO_RESOLVED_BUYER',
  'RESOLVED_BUYER',
] as const satisfies readonly DisputeStatus[];
