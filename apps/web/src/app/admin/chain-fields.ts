import {
  accountEmailSchema,
  chainContactEmailSchema,
  chainContactPhoneSchema,
  chainPibSchema,
} from '@so/contracts';

/**
 * Client-side checks for the chain forms, using the same contract schemas the
 * API validates with, so the form and the server cannot disagree.
 */
interface FieldSchema {
  safeParse(value: unknown): { success: boolean };
}

const matches = (schema: FieldSchema, value: string) => schema.safeParse(value.trim()).success;
const emptyOr = (schema: FieldSchema, value: string) =>
  value.trim().length === 0 || matches(schema, value);

export const isValidPib = (value: string) => matches(chainPibSchema, value);
export const isValidOwnerEmail = (value: string) => matches(accountEmailSchema, value);
export const isValidOptionalEmail = (value: string) => emptyOr(chainContactEmailSchema, value);
export const isValidOptionalPhone = (value: string) => emptyOr(chainContactPhoneSchema, value);
