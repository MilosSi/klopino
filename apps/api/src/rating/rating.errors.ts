export type RatingErrorReason = 'NOT_COLLECTED' | 'CLOSED' | 'EXISTS';

export class RatingError extends Error {
  readonly code: string;
  constructor(readonly reason: RatingErrorReason) {
    super(`Rating failure: ${reason}`);
    this.name = 'RatingError';
    this.code = `RATING_${reason}`;
  }
}
