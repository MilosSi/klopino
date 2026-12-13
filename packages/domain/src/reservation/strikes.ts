import type { BuyerStatus } from '../enums';

// Strike & ban rules: strikes expire on a rolling 90 days (a strike is active
// while expiresAt > now — the API counts it in SQL); 2 active strikes ⇒ a
// 30-day ban that auto-lifts.

const DAY_MS = 24 * 60 * 60 * 1000;

export const STRIKE_EXPIRY_DAYS = 90;
export const BAN_THRESHOLD = 2;
export const BAN_DURATION_DAYS = 30;

export function strikeExpiresAt(issuedAt: Date): Date {
  return new Date(issuedAt.getTime() + STRIKE_EXPIRY_DAYS * DAY_MS);
}

export function reachesBanThreshold(activeStrikeCount: number): boolean {
  return activeStrikeCount >= BAN_THRESHOLD;
}

export function banExpiresAt(bannedAt: Date): Date {
  return new Date(bannedAt.getTime() + BAN_DURATION_DAYS * DAY_MS);
}

export function isBuyerBanned(
  buyer: { readonly status: BuyerStatus; readonly banExpiresAt: Date | null },
  now: Date,
): boolean {
  // Admin ban without an expiry is permanent — only an explicit unban lifts it.
  if (buyer.status === 'BANNED' && buyer.banExpiresAt === null) return true;
  return buyer.banExpiresAt !== null && now.getTime() < buyer.banExpiresAt.getTime();
}
