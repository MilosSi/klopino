import { VENUE_TYPES } from '@so/domain';
import { z } from 'zod';

/**
 * Push notifications + favorites.
 *
 * Every send carries `{ kind, subjectId }` in its data payload; the app routes
 * the tap on `kind` (deep link). The union is shared so the client can switch
 * exhaustively.
 */
export const PUSH_KINDS = [
  'WINDOW_REMINDER',
  'NO_SHOW_QUESTION',
  'VENUE_CANCELLED',
  'OFFER_PUBLISHED',
  'BAN_LIFTED',
  'DISPUTE_RESOLVED',
  // Separate kind so the at-most-once ledger row claimed by the
  // original DISPUTE_RESOLVED send can never swallow the changed-decision push.
  'DISPUTE_OVERRIDDEN',
  'RATE_REMINDER',
  'PRIORITY_EARNED',
  'PRIORITY_RESERVED',
] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** App locales — the server composes notification copy per device language. */
export const PUSH_LOCALES = ['sr', 'en', 'ru'] as const;
export type PushLocale = (typeof PUSH_LOCALES)[number];

/** Register the device's Expo push token (only while „Obaveštenja" is on). */
export const pushTokenRegisterRequestSchema = z.object({
  token: z.string().min(1).max(300),
  platform: z.enum(['ios', 'android']),
  locale: z.enum(PUSH_LOCALES),
});
export type PushTokenRegisterRequest = z.infer<typeof pushTokenRegisterRequestSchema>;

/** Unregister on toggle-off / logout. */
export const pushTokenUnregisterRequestSchema = z.object({
  token: z.string().min(1).max(300),
});
export type PushTokenUnregisterRequest = z.infer<typeof pushTokenUnregisterRequestSchema>;

/**
 * One in-app inbox row — the copy AS SENT (device locale at send time) plus
 * the same { kind, subjectId } payload a push tap routes on. `seen` derives
 * from the buyer's watermark server-side.
 */
export const buyerNotificationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(PUSH_KINDS),
  subjectId: z.uuid(),
  title: z.string(),
  body: z.string(),
  createdAt: z.date(),
  seen: z.boolean(),
});
export type BuyerNotification = z.infer<typeof buyerNotificationSchema>;

/** A followed venue as the „Pratiš" list renders it (same visual contract as cards). */
export const venueFollowResponseSchema = z.object({
  venueId: z.uuid(),
  name: z.string(),
  address: z.string(),
  type: z.enum(VENUE_TYPES),
  logoUrl: z.string().nullable(),
  // The venue's EFFECTIVE template publish time ("17:00", Belgrade local) —
  // "ponude obično oko 17h" on the Pratiš list; null = no template yet.
  usualPublishTime: z.string().nullable(),
});
export type VenueFollowResponse = z.infer<typeof venueFollowResponseSchema>;
