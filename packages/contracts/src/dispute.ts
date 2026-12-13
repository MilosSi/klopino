import { DISPUTE_STATUSES, RESERVATION_STATUSES } from '@so/domain';
import { z } from 'zod';

export const disputeOpenRequestSchema = z.object({
  swipe: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .optional(),
  receiptPhotoKey: z.string().max(300).optional(),
  bagPhotoKey: z.string().max(300).optional(),
  // The buyer's "šta se desilo" text. Optional — the receipt photo is
  // the mandatory evidence (S7a); stored as disputes.buyerDescription.
  description: z.string().min(1).max(1000).optional(),
});
export type DisputeOpenRequest = z.infer<typeof disputeOpenRequestSchema>;

/**
 * Buyer-facing dispute view — status + reservation context for the status
 * screen; no internal fields (admin notes/resolvedBy never cross). Photos
 * cross as short-lived presigned GET URLs (the storage KEY stays server-side);
 * null = not attached / presign failed.
 */
export const buyerDisputeResponseSchema = z.object({
  id: z.uuid(),
  reservationId: z.uuid(),
  status: z.enum(DISPUTE_STATUSES),
  openedAt: z.date(),
  reservationStatus: z.enum(RESERVATION_STATUSES),
  venueName: z.string(),
  reservationCode: z.string(),
  receiptPhotoUrl: z.string().nullable(),
  bagPhotoUrl: z.string().nullable(),
  // The buyer's OWN "šta se desilo" text, echoed back on the status screen.
  description: z.string().nullable(),
});
export type BuyerDisputeResponse = z.infer<typeof buyerDisputeResponseSchema>;
