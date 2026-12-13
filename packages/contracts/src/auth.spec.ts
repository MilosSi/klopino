import { loginRequestSchema, meResponseSchema } from './auth';

describe('loginRequestSchema', () => {
  it('accepts a valid email and password', () => {
    const result = loginRequestSchema.safeParse({
      email: 'staff@chain.test',
      password: 'secret123',
    });
    expect(result.success).toBe(true);
  });

  it('rejects an invalid email', () => {
    const result = loginRequestSchema.safeParse({ email: 'not-an-email', password: 'secret' });
    expect(result.success).toBe(false);
  });

  it('rejects an empty password', () => {
    const result = loginRequestSchema.safeParse({ email: 'staff@chain.test', password: '' });
    expect(result.success).toBe(false);
  });

  it('accepts rememberMe: true (persistent refresh cookie)', () => {
    const result = loginRequestSchema.safeParse({
      email: 'staff@chain.test',
      password: 'secret123',
      rememberMe: true,
    });
    expect(result.success).toBe(true);
  });

  it('accepts omitted rememberMe (older clients, tests → false)', () => {
    const result = loginRequestSchema.safeParse({
      email: 'staff@chain.test',
      password: 'secret123',
    });
    expect(result.success).toBe(true);
  });
});

describe('meResponseSchema', () => {
  const base = {
    id: '018f9a1e-0000-7000-8000-000000000000',
    name: 'Ana Anić',
    email: 'ana@primer.test',
    phone: '+381601234567',
    status: 'ACTIVE' as const,
    banExpiresAt: null,
    savedMealsCount: 3,
    emailVerified: true,
    activeStrikeCount: 1,
    strikeLimit: 2,
  };

  it('accepts the buyer self-view shape (own profile)', () => {
    expect(meResponseSchema.safeParse(base).success).toBe(true);
  });

  it('carries the strike limit as data (domain BAN_THRESHOLD, never client-side)', () => {
    const { strikeLimit: _s, ...withoutLimit } = base;
    expect(meResponseSchema.safeParse(withoutLimit).success).toBe(false);
  });

  it('strips fields outside the whitelist (e.g. passwordHash never leaks)', () => {
    const parsed = meResponseSchema.parse({ ...base, passwordHash: 'secret-hash' });
    expect('passwordHash' in parsed).toBe(false);
  });

  it('requires emailVerified and activeStrikeCount', () => {
    const { activeStrikeCount: _c, emailVerified: _v, ...withoutDerived } = base;
    void _c;
    void _v;
    expect(meResponseSchema.safeParse(withoutDerived).success).toBe(false);
  });
});
