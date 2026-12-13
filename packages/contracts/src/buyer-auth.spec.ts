import {
  buyerLoginRequestSchema,
  buyerRegisterRequestSchema,
  buyerResendVerificationRequestSchema,
  buyerVerifyEmailRequestSchema,
} from './buyer-auth';

const validRegister = {
  name: 'Ana Anić',
  email: 'ana@primer.test',
  password: 'Str0ngP@ssword',
  confirmPassword: 'Str0ngP@ssword',
  phone: '+381601234567',
};

describe('buyerRegisterRequestSchema', () => {
  it('parses a valid registration', () => {
    expect(buyerRegisterRequestSchema.safeParse(validRegister).success).toBe(true);
  });

  it('rejects a mismatched confirmPassword and a missing one', () => {
    expect(
      buyerRegisterRequestSchema.safeParse({ ...validRegister, confirmPassword: 'Different-pw1' })
        .success,
    ).toBe(false);
    const { confirmPassword: _omit, ...withoutConfirm } = validRegister;
    void _omit;
    expect(buyerRegisterRequestSchema.safeParse(withoutConfirm).success).toBe(false);
  });

  it('rejects a non-Serbian-mobile phone', () => {
    for (const phone of ['+3811234567', '0601234567', '+385601234567', '+381601']) {
      expect(buyerRegisterRequestSchema.safeParse({ ...validRegister, phone }).success).toBe(false);
    }
  });

  it('accepts 8- and 9-digit national numbers (after +381)', () => {
    expect(
      buyerRegisterRequestSchema.safeParse({ ...validRegister, phone: '+38160123456' }).success,
    ).toBe(true);
    expect(
      buyerRegisterRequestSchema.safeParse({ ...validRegister, phone: '+381601234567' }).success,
    ).toBe(true);
  });

  it('rejects a password shorter than 10 chars', () => {
    expect(
      buyerRegisterRequestSchema.safeParse({ ...validRegister, password: 'short' }).success,
    ).toBe(false);
  });

  it('rejects a blank name and an invalid email', () => {
    expect(buyerRegisterRequestSchema.safeParse({ ...validRegister, name: '' }).success).toBe(
      false,
    );
    expect(
      buyerRegisterRequestSchema.safeParse({ ...validRegister, email: 'not-an-email' }).success,
    ).toBe(false);
  });
});

describe('buyerLoginRequestSchema', () => {
  it('parses email + password', () => {
    expect(
      buyerLoginRequestSchema.safeParse({ email: 'ana@primer.test', password: 'x' }).success,
    ).toBe(true);
  });
  it('rejects a missing password', () => {
    expect(buyerLoginRequestSchema.safeParse({ email: 'ana@primer.test' }).success).toBe(false);
  });
});

describe('buyerVerifyEmailRequestSchema', () => {
  it('requires an opaque token', () => {
    expect(buyerVerifyEmailRequestSchema.safeParse({ token: 'a'.repeat(30) }).success).toBe(true);
    expect(buyerVerifyEmailRequestSchema.safeParse({ token: 'short' }).success).toBe(false);
  });
});

describe('buyerResendVerificationRequestSchema', () => {
  it('takes an email', () => {
    expect(
      buyerResendVerificationRequestSchema.safeParse({ email: 'ana@primer.test' }).success,
    ).toBe(true);
  });
});
