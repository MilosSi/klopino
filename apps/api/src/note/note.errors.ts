export type VenueNoteErrorReason = 'DATE_IN_PAST' | 'FORBIDDEN';

/** Typed venue-note refusals → stable error codes the web translates via i18n. */
export class VenueNoteError extends Error {
  readonly code: string;

  constructor(readonly reason: VenueNoteErrorReason) {
    super(`Venue note refused: ${reason}`);
    this.name = 'VenueNoteError';
    this.code = `NOTE_${reason}`; // → NOTE_DATE_IN_PAST / NOTE_FORBIDDEN
  }
}
