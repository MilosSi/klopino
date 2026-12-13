import {
  disputeOpenRequestSchema,
  type BuyerDisputeResponse,
  type UploadTargetResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { ApiError, apiFetch } from './api-client';
import { RESERVATIONS_KEY } from './reservations';
import type { Wire } from './wire';

export const DISPUTES_KEY = ['disputes', 'mine'] as const;

export function reviveDispute(wire: Wire<BuyerDisputeResponse>): BuyerDisputeResponse {
  return { ...wire, openedAt: new Date(wire.openedAt) };
}

/** The buyer's own disputes — powers the status screen + history-row entry. */
export function useMyDisputes() {
  return useQuery({
    queryKey: DISPUTES_KEY,
    queryFn: async () => {
      const rows = await apiFetch<Wire<BuyerDisputeResponse>[]>('/me/disputes');
      return rows.map(reviveDispute);
    },
  });
}

/** A locally picked (already downscaled) photo ready for the presigned POST. */
export interface PickedPhoto {
  uri: string;
  fileName: string;
  contentType: string;
  ext: string;
}

/**
 * Presigned POST upload (same contract as the web uploads): ask the API for
 * a namespaced target, then send the file straight to storage — bytes never
 * pass through the API; the open() call later verifies the object server-side.
 */
async function uploadPhoto(photo: PickedPhoto): Promise<string> {
  const target = await apiFetch<UploadTargetResponse>('/me/disputes/upload-url', {
    method: 'POST',
    body: { contentType: photo.contentType, ext: photo.ext },
  });
  const form = new FormData();
  for (const [field, value] of Object.entries(target.fields)) {
    form.append(field, value);
  }
  if (Platform.OS === 'web') {
    const blob = await (await fetch(photo.uri)).blob();
    form.append('file', blob, photo.fileName);
  } else {
    // React Native FormData file part — not a DOM Blob, hence the assertion.
    form.append('file', {
      uri: photo.uri,
      name: photo.fileName,
      type: photo.contentType,
    } as unknown as Blob);
  }
  const res = await fetch(target.url, { method: 'POST', body: form });
  if (!res.ok) {
    throw new ApiError(res.status, 'UPLOAD_FAILED');
  }
  return target.key;
}

export interface OpenDisputeInput {
  reservationId: string;
  receipt: PickedPhoto;
  bag?: PickedPhoto | null;
  description?: string;
}

/** Upload receipt (+ optional bag) then open the dispute (S7a photo path). */
export function useOpenDispute() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: OpenDisputeInput) => {
      const receiptPhotoKey = await uploadPhoto(input.receipt);
      const bagPhotoKey = input.bag ? await uploadPhoto(input.bag) : undefined;
      const body = disputeOpenRequestSchema.parse({
        receiptPhotoKey,
        ...(bagPhotoKey ? { bagPhotoKey } : {}),
        ...(input.description ? { description: input.description } : {}),
      });
      const wire = await apiFetch<Wire<BuyerDisputeResponse>>(
        `/reservations/${input.reservationId}/dispute`,
        { method: 'POST', body },
      );
      return reviveDispute(wire);
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: DISPUTES_KEY });
      // An auto-resolve can flip the reservation COLLECTED — refresh both.
      void client.invalidateQueries({ queryKey: RESERVATIONS_KEY });
    },
  });
}
