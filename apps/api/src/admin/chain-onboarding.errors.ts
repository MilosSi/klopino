/**
 * Chain onboarding conflict. Thrown before the create tx when a
 * live chain already uses the PIB, or a live user already uses the first-owner
 * email — a uniqueness conflict (409), surfaced as a stable code the frontends
 * translate. Pre-checking (rather than letting a 23505 abort the tx) keeps the
 * atomic chain+owner insert clean and gives the client a precise reason.
 */
// EMAIL_TAKEN_IN_CHAIN : the clashing account lives in the
// ACTOR's own chain — the person already exists, assign them a venue instead
// of re-creating. A clash in another chain stays the opaque EMAIL_TAKEN.
export type OnboardingConflictReason =
  | 'PIB_TAKEN'
  | 'EMAIL_TAKEN'
  | 'EMAIL_TAKEN_IN_CHAIN';

export class OnboardingConflictError extends Error {
  readonly code: string;
  constructor(readonly reason: OnboardingConflictReason) {
    super(`Chain onboarding conflict: ${reason}`);
    this.name = 'OnboardingConflictError';
    this.code = `ONBOARDING_${reason}`;
  }
}
