import type { DisputeStatus } from '@so/contracts';

/**
 * Short human reference for a dispute ("#SP-AB3F") — derived from the UUID
 * tail, so references stay non-enumerable (CLAUDE.md: no sequential ids).
 */
export function disputeDisplayCode(disputeId: string): string {
  return `SP-${disputeId.slice(-4).toUpperCase()}`;
}

/** Active step index in the 3-step timeline: 0 received, 1 in review, 2 resolved. */
export function disputeStep(status: DisputeStatus): 0 | 1 | 2 {
  return status === 'OPEN' ? 1 : 2;
}

export function isDisputeResolved(status: DisputeStatus): boolean {
  return status !== 'OPEN';
}
