import type { ReservationStatus } from '../enums';

/** Thrown when an event is not allowed from the current status. */
export class InvalidTransitionError extends Error {
  readonly code = 'RESERVATION_INVALID_TRANSITION';
  constructor(
    readonly from: ReservationStatus,
    readonly event: string,
  ) {
    super(`Invalid transition: cannot apply "${event}" from "${from}"`);
    this.name = 'InvalidTransitionError';
  }
}

/** Thrown when an action is attempted after its deadline. */
export class DeadlinePassedError extends Error {
  readonly code = 'RESERVATION_DEADLINE_PASSED';
  constructor(readonly deadline: string) {
    super(`Action attempted after the ${deadline} deadline`);
    this.name = 'DeadlinePassedError';
  }
}

/**
 * Thrown when a collection is attempted outside its allowed time window.
 * `bound` says which edge was crossed: `before` the window opened (buyer swipe
 * only) or `after` it closed (windowEnd + 60min, both confirm and swipe).
 */
export class OutsideCollectionWindowError extends Error {
  readonly code = 'RESERVATION_OUTSIDE_COLLECTION_WINDOW';
  constructor(
    readonly bound: 'before' | 'after',
    readonly event: string,
  ) {
    super(`"${event}" attempted ${bound} the collection window`);
    this.name = 'OutsideCollectionWindowError';
  }
}
