import { venueProfileUpdateRequestSchema } from '@so/contracts';

export const VENUE_TYPES = ['BAKERY', 'RESTAURANT', 'MARKET', 'PASTRY'] as const;

export interface Draft {
  name: string;
  type: (typeof VENUE_TYPES)[number];
  address: string;
  lat: string;
  lng: string;
  fiscalArticleName: string;
  bagDescription: string;
}

export type DraftErrors = Partial<
  Record<'name' | 'address' | 'coords' | 'fiscalArticleName', string>
>;

export const FIELD_ERROR_KEYS: Record<keyof DraftErrors, string> = {
  name: 'lokali.err.name',
  address: 'lokali.err.address',
  coords: 'lokali.err.coords',
  fiscalArticleName: 'lokali.err.fiscal',
};

/**
 * Validate through the SAME contracts schema the API enforces and map issues
 * to per-field i18n keys (the Ponuda wizard pattern).
 */
export function validateDraft(draft: Draft): {
  request: ReturnType<typeof venueProfileUpdateRequestSchema.parse> | null;
  errors: DraftErrors;
} {
  const candidate = {
    name: draft.name.trim(),
    type: draft.type,
    address: draft.address.trim(),
    lat: Number(draft.lat),
    lng: Number(draft.lng),
    fiscalArticleName: draft.fiscalArticleName.trim(),
    // O12: empty clears the venue copy — the buyer app then falls back to the
    // generic per-type description.
    bagDescription: draft.bagDescription.trim() === '' ? null : draft.bagDescription.trim(),
  };
  // The PATCH schema is partial; a blank required field must still fail, so
  // empty strings are checked explicitly before the schema pass.
  const errors: DraftErrors = {};
  if (candidate.name === '') errors.name = FIELD_ERROR_KEYS.name;
  if (candidate.address === '') errors.address = FIELD_ERROR_KEYS.address;
  if (candidate.fiscalArticleName === '')
    errors.fiscalArticleName = FIELD_ERROR_KEYS.fiscalArticleName;
  // Number('') === 0 — a cleared field is NOT the coordinate 0,0 (Null
  // Island), so it must fail before the schema pass: 0/0 is schema-valid and
  // would otherwise persist silently.
  if (
    draft.lat.trim() === '' ||
    draft.lng.trim() === '' ||
    Number.isNaN(candidate.lat) ||
    Number.isNaN(candidate.lng)
  ) {
    errors.coords = FIELD_ERROR_KEYS.coords;
  }
  const parsed = venueProfileUpdateRequestSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (field === 'lat' || field === 'lng') errors.coords = FIELD_ERROR_KEYS.coords;
      else if (field === 'name') errors.name = FIELD_ERROR_KEYS.name;
      else if (field === 'address') errors.address = FIELD_ERROR_KEYS.address;
      else if (field === 'fiscalArticleName')
        errors.fiscalArticleName = FIELD_ERROR_KEYS.fiscalArticleName;
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { request: null, errors };
  return { request: parsed.data, errors: {} };
}
