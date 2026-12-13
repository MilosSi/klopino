import { PUSH_KINDS, type PushKind } from '@so/contracts';

export interface PushRoute {
  pathname: string;
  params?: Record<string, string>;
}

function isPushKind(value: unknown): value is PushKind {
  return typeof value === 'string' && (PUSH_KINDS as readonly string[]).includes(value);
}

/**
 * Notification tap → screen. The payload comes from the server
 * (`{ kind, subjectId }`); anything malformed routes nowhere — a bad push must
 * never crash the app. Exhaustive over PushKind.
 */
export function routeForPush(data: unknown): PushRoute | null {
  if (typeof data !== 'object' || data === null) return null;
  const { kind, subjectId } = data as { kind?: unknown; subjectId?: unknown };
  if (!isPushKind(kind) || typeof subjectId !== 'string' || subjectId.length === 0) {
    return null;
  }
  switch (kind) {
    case 'WINDOW_REMINDER':
    case 'VENUE_CANCELLED':
    // The rating lives on the collected reservation's history row.
    case 'RATE_REMINDER':
    // The auto-made reservation (with its code) sits on the Aktivna tab.
    case 'PRIORITY_RESERVED':
      return { pathname: '/reservations' };
    case 'NO_SHOW_QUESTION':
      return { pathname: '/dispute/new/[reservationId]', params: { reservationId: subjectId } };
    case 'OFFER_PUBLISHED':
      return { pathname: '/offer/[dailyOfferId]', params: { dailyOfferId: subjectId } };
    case 'BAN_LIFTED':
    // The token lives on the Profil (count + aim entry).
    case 'PRIORITY_EARNED':
      return { pathname: '/profile' };
    case 'DISPUTE_RESOLVED':
    case 'DISPUTE_OVERRIDDEN':
      return { pathname: '/dispute/[disputeId]', params: { disputeId: subjectId } };
    default: {
      const exhausted: never = kind;
      return exhausted;
    }
  }
}
