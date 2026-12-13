import { accountEmailSchema } from './account-email';
import { buyerLoginRequestSchema, buyerRegisterRequestSchema } from './buyer-auth';
import { loginRequestSchema } from './auth';

// One account per address, whatever casing or stray whitespace a keyboard or
// autofill adds: identity emails are compared and stored in canonical form.
describe('accountEmailSchema', () => {
  it('trims and lower-cases before validating', () => {
    expect(accountEmailSchema.parse('  Ana.Anic@Example.COM ')).toBe('ana.anic@example.com');
  });

  it('still rejects what is not an email address', () => {
    expect(accountEmailSchema.safeParse('  not-an-email ').success).toBe(false);
    expect(accountEmailSchema.safeParse('').success).toBe(false);
  });

  it('applies the length limit to the canonical form', () => {
    const local = 'a'.repeat(148);
    expect(accountEmailSchema.safeParse(`  ${local}@example.com  `).success).toBe(true);
    expect(accountEmailSchema.safeParse(`${local}x@example.com`).success).toBe(false);
  });

  it('is what the auth contracts use', () => {
    expect(buyerLoginRequestSchema.parse({ email: 'Ana@Example.com', password: 'x' }).email).toBe(
      'ana@example.com',
    );
    expect(loginRequestSchema.parse({ email: ' Owner@Example.com', password: 'x' }).email).toBe(
      'owner@example.com',
    );
    const reg = buyerRegisterRequestSchema.parse({
      name: 'Ana',
      email: 'ANA@EXAMPLE.COM',
      password: 'Str0ng-password',
      confirmPassword: 'Str0ng-password',
      phone: '+381601234567',
    });
    expect(reg.email).toBe('ana@example.com');
  });
});
