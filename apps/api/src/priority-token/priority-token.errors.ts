export type PriorityTokenErrorReason = 'UNAVAILABLE';

export class PriorityTokenError extends Error {
  readonly code: string;
  constructor(readonly reason: PriorityTokenErrorReason) {
    super(`Priority token failure: ${reason}`);
    this.name = 'PriorityTokenError';
    this.code = `PRIORITY_TOKEN_${reason}`;
  }
}
