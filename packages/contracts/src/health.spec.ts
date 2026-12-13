import { deepHealthResponseSchema } from './health';

describe('deepHealthResponseSchema', () => {
  const base = {
    status: 'ok' as const,
    db: true,
    storage: true,
    crons: [
      {
        name: 'auto-close',
        status: 'ok' as const,
        healthy: true,
        lastSuccessAt: new Date(),
      },
      {
        name: 'monthly-invoice',
        status: 'never' as const,
        healthy: true,
        lastSuccessAt: null,
      },
    ],
  };

  it('accepts a healthy payload', () => {
    expect(deepHealthResponseSchema.safeParse(base).success).toBe(true);
  });

  it('accepts a degraded payload with a stale cron', () => {
    expect(
      deepHealthResponseSchema.safeParse({
        ...base,
        status: 'degraded',
        crons: [
          {
            name: 'auto-close',
            status: 'stale',
            healthy: false,
            lastSuccessAt: new Date(),
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('rejects an unknown overall status', () => {
    expect(deepHealthResponseSchema.safeParse({ ...base, status: 'meh' }).success).toBe(false);
  });

  it('rejects an unknown cron status', () => {
    expect(
      deepHealthResponseSchema.safeParse({
        ...base,
        crons: [{ ...base.crons[0], status: 'zombie' }],
      }).success,
    ).toBe(false);
  });

  it('rejects a string lastSuccessAt — the API serializes Date instances', () => {
    expect(
      deepHealthResponseSchema.safeParse({
        ...base,
        crons: [{ ...base.crons[0], lastSuccessAt: '2026-08-19T12:00:00Z' }],
      }).success,
    ).toBe(false);
  });

  it('strips unknown fields — no accidental leaks by construction', () => {
    const parsed = deepHealthResponseSchema.parse({
      ...base,
      internalDbUrl: 'postgres://leak',
    });
    expect(parsed).not.toHaveProperty('internalDbUrl');
  });
});
