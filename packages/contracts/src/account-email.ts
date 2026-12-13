import { z } from 'zod';

/**
 * The email address that identifies an account (buyer or staff). Normalized
 * to its canonical form — trimmed, lower-cased — before validation, so the
 * same mailbox can never become two accounts and login/reset work whatever
 * casing the user types. The database enforces the same canonical form.
 */
export const accountEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(160));
