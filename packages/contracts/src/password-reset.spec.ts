import {
  changePasswordRequestSchema,
  forgotPasswordRequestSchema,
  resetPasswordRequestSchema,
} from './password-reset';

describe('forgotPasswordRequestSchema', () => {
  it('accepts a valid email', () => {
    expect(forgotPasswordRequestSchema.safeParse({ email: 'staff@chain.test' }).success).toBe(true);
  });

  it('rejects an invalid email', () => {
    expect(forgotPasswordRequestSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });

  it('rejects an over-long email (>160)', () => {
    const email = `${'a'.repeat(160)}@x.test`;
    expect(forgotPasswordRequestSchema.safeParse({ email }).success).toBe(false);
  });
});

describe('resetPasswordRequestSchema', () => {
  const token = 'a'.repeat(43);

  it('accepts a valid token + new password', () => {
    expect(
      resetPasswordRequestSchema.safeParse({
        token,
        newPassword: 'new-strong-pw',
      }).success,
    ).toBe(true);
  });

  it('rejects a short token (<20)', () => {
    expect(
      resetPasswordRequestSchema.safeParse({
        token: 'short',
        newPassword: 'new-strong-pw',
      }).success,
    ).toBe(false);
  });

  it('rejects a weak new password (<10)', () => {
    expect(resetPasswordRequestSchema.safeParse({ token, newPassword: 'short' }).success).toBe(
      false,
    );
  });
});

describe('changePasswordRequestSchema', () => {
  it('accepts a current + new password', () => {
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: 'whatever',
        newPassword: 'new-strong-pw',
      }).success,
    ).toBe(true);
  });

  it('rejects an empty current password', () => {
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: '',
        newPassword: 'new-strong-pw',
      }).success,
    ).toBe(false);
  });

  it('rejects a weak new password (<10)', () => {
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: 'whatever',
        newPassword: 'short',
      }).success,
    ).toBe(false);
  });
});
