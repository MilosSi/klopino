import { describe, expect, it } from 'vitest';
import {
  isValidOptionalEmail,
  isValidOptionalPhone,
  isValidOwnerEmail,
  isValidPib,
} from './chain-fields';

describe('chain form fields (validated with the API contract schemas)', () => {
  it('PIB: 8–13 digits, surrounding spaces ignored', () => {
    expect(isValidPib(' 108452391 ')).toBe(true);
    expect(isValidPib('1084523')).toBe(false);
    expect(isValidPib('10845239x')).toBe(false);
  });

  it('owner email is required and must be an address', () => {
    expect(isValidOwnerEmail('Vlasnik@Uzorak.test')).toBe(true);
    expect(isValidOwnerEmail('')).toBe(false);
    expect(isValidOwnerEmail('vlasnik@')).toBe(false);
  });

  it('optional email: empty is fine, otherwise it must be an address', () => {
    expect(isValidOptionalEmail('  ')).toBe(true);
    expect(isValidOptionalEmail('fakture@uzorak.test')).toBe(true);
    expect(isValidOptionalEmail('fakture@uzorak')).toBe(false);
  });

  it('optional phone: empty is fine, otherwise 6–15 digits with usual separators', () => {
    expect(isValidOptionalPhone('')).toBe(true);
    expect(isValidOptionalPhone('+381 60 123 4567')).toBe(true);
    expect(isValidOptionalPhone('12345')).toBe(false);
    expect(isValidOptionalPhone('060-abc')).toBe(false);
  });
});
