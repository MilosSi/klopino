/**
 * Offer-template uniqueness conflict: at most one LIVE chain default per
 * chain and one live override per venue (partial unique indexes). Raised when a
 * create hits an existing live row — the client should PATCH or DELETE it. The
 * Ponuda screen avoids this state by construction; the stable code exists for
 * the race (two owners, two tabs).
 */
export class OfferTemplateConflictError extends Error {
  readonly code = 'OFFER_TEMPLATE_EXISTS';
  constructor() {
    super('a live offer template already exists for this scope');
    this.name = 'OfferTemplateConflictError';
  }
}

/**
 * A line's price falls outside its category's platform range
 * (bag_category_limits — seeded data, admin-changeable without a release).
 * Raised at template write time; the client shows the range next to the field.
 */
export class OfferTemplateRangeError extends Error {
  readonly code = 'BAG_PRICE_OUT_OF_RANGE';
  constructor() {
    super('a line price is outside its category range');
    this.name = 'OfferTemplateRangeError';
  }
}
