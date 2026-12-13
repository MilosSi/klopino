import { buyers } from '@so/db/schema';

let buyerSeq = 0;

/**
 * A valid buyer insert row. The email is unique
 * per call so the partial-unique index never trips across a suite's inserts.
 * Verified (`emailVerifiedAt` set) by default so reserve/collect-flow tests pass;
 * pass `emailVerifiedAt: null` to exercise the email-verification reserve gate.
 * Override `phone` where a test needs a specific value (e.g. S9 suffix lookup).
 */
export function buyerValues(
  overrides: Partial<typeof buyers.$inferInsert> = {},
): typeof buyers.$inferInsert {
  buyerSeq += 1;
  return {
    name: `Kupac ${buyerSeq}`,
    email: `buyer-${buyerSeq}@test.local`,
    passwordHash: 'test-placeholder-hash',
    phone: `+38160${String(buyerSeq).padStart(7, '0')}`,
    emailVerifiedAt: new Date(),
    ...overrides,
  };
}
