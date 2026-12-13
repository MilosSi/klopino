export type DisputeReason =
  | 'DEADLINE_PASSED'
  | 'WRONG_STATE'
  | 'ALREADY_OPEN'
  | 'RECEIPT_REQUIRED'
  | 'KEY_NOT_OWNED';

export class DisputeError extends Error {
  readonly code: string;
  constructor(readonly reason: DisputeReason) {
    super(`Dispute failure: ${reason}`);
    this.name = 'DisputeError';
    this.code = `DISPUTE_${reason}`;
  }
}
