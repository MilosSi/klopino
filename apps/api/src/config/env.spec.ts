import { validateEnv, validatedEnv } from './env';

/** Minimal valid env: only the required field with no default. */
const WITH_SECRET = {
  JWT_ACCESS_SECRET: 'test-only-access-secret-0123456789-abcdef',
};

describe('validateEnv', () => {
  it('applies defaults when optional vars are missing', () => {
    const env = validateEnv({ ...WITH_SECRET });
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.CORS_ORIGINS).toEqual([]);
  });

  it('coerces PORT from string to number', () => {
    const env = validateEnv({ ...WITH_SECRET, PORT: '8080' });
    expect(env.PORT).toBe(8080);
  });

  it('validatedEnv() returns the exact last validated object — transformed values (CORS array) survive, unlike a process.env round-trip', () => {
    // Regression: @nestjs/config assigns only string/boolean/number back to
    // process.env, so re-validating process.env in main.ts silently dropped
    // CORS_ORIGINS (an array after transform) and booted with CORS off.
    const env = validateEnv({
      ...WITH_SECRET,
      CORS_ORIGINS: 'http://localhost:5173',
    });
    expect(validatedEnv()).toBe(env);
    expect(validatedEnv().CORS_ORIGINS).toEqual(['http://localhost:5173']);
  });

  it('parses CORS_ORIGINS into a trimmed, non-empty array', () => {
    const env = validateEnv({
      ...WITH_SECRET,
      CORS_ORIGINS: 'http://a.test, http://b.test ,',
    });
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('parses TRUST_PROXY into an express trust-proxy value', () => {
    // Default/off: req.ip stays the socket address — safe without a proxy.
    expect(validateEnv({ ...WITH_SECRET }).TRUST_PROXY).toBe(false);
    expect(
      validateEnv({ ...WITH_SECRET, TRUST_PROXY: 'false' }).TRUST_PROXY,
    ).toBe(false);
    // Hop count for a known number of proxies in front of the app.
    expect(validateEnv({ ...WITH_SECRET, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(
      1,
    );
    // Named/subnet values pass through verbatim to express.
    expect(
      validateEnv({ ...WITH_SECRET, TRUST_PROXY: 'loopback' }).TRUST_PROXY,
    ).toBe('loopback');
    expect(
      validateEnv({ ...WITH_SECRET, TRUST_PROXY: '10.0.0.0/8' }).TRUST_PROXY,
    ).toBe('10.0.0.0/8');
    expect(
      validateEnv({ ...WITH_SECRET, TRUST_PROXY: 'true' }).TRUST_PROXY,
    ).toBe(true);
  });

  it('RATE_LIMIT_DISABLED defaults to false and parses only the literal "true" (e2e escape hatch)', () => {
    expect(validateEnv({ ...WITH_SECRET }).RATE_LIMIT_DISABLED).toBe(false);
    expect(
      validateEnv({ ...WITH_SECRET, RATE_LIMIT_DISABLED: 'false' })
        .RATE_LIMIT_DISABLED,
    ).toBe(false);
    expect(
      validateEnv({ ...WITH_SECRET, RATE_LIMIT_DISABLED: 'true' })
        .RATE_LIMIT_DISABLED,
    ).toBe(true);
  });

  it('SENTRY_DSN is optional (unset = Sentry off) and passes through when set', () => {
    expect(validateEnv({ ...WITH_SECRET }).SENTRY_DSN).toBeUndefined();
    expect(
      validateEnv({
        ...WITH_SECRET,
        SENTRY_DSN: 'https://key@o0.ingest.sentry.io/1',
      }).SENTRY_DSN,
    ).toBe('https://key@o0.ingest.sentry.io/1');
  });

  it('throws naming the offending key on invalid NODE_ENV', () => {
    expect(() => validateEnv({ ...WITH_SECRET, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });

  it('throws naming the offending key on non-numeric PORT', () => {
    expect(() => validateEnv({ ...WITH_SECRET, PORT: 'abc' })).toThrow(/PORT/);
  });

  it('does not leak the offending value in the error message', () => {
    expect(() =>
      validateEnv({ ...WITH_SECRET, PORT: 'super-secret-value' }),
    ).not.toThrow(/super-secret-value/);
  });

  it('defaults infra connection vars to the local docker-compose services', () => {
    const env = validateEnv({ ...WITH_SECRET });
    expect(env.DATABASE_URL).toBe(
      'postgres://klopino:klopino@localhost:5432/klopino',
    );
    expect(env.SMTP_HOST).toBe('localhost');
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.S3_ENDPOINT).toBe('http://localhost:9000');
    expect(env.S3_BUCKET).toBe('klopino');
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it('treats S3_FORCE_PATH_STYLE="false" as boolean false', () => {
    expect(
      validateEnv({ ...WITH_SECRET, S3_FORCE_PATH_STYLE: 'false' })
        .S3_FORCE_PATH_STYLE,
    ).toBe(false);
  });

  it('defaults infra provider selectors (real smtp/s3 in dev)', () => {
    const env = validateEnv({ ...WITH_SECRET });
    expect(env.EMAIL_PROVIDER).toBe('smtp');
    expect(env.STORAGE_PROVIDER).toBe('s3');
    expect(env.EMAIL_FROM).toBe('Klopino <no-reply@klopino.example>');
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.S3_PRESIGN_TTL_S).toBe(900);
  });

  it('rejects an unknown EMAIL_PROVIDER', () => {
    expect(() =>
      validateEnv({ ...WITH_SECRET, EMAIL_PROVIDER: 'carrier-pigeon' }),
    ).toThrow(/EMAIL_PROVIDER/);
  });

  it('SMTP_REQUIRE_TLS defaults to false and parses "true"', () => {
    expect(validateEnv(WITH_SECRET).SMTP_REQUIRE_TLS).toBe(false);
    expect(
      validateEnv({ ...WITH_SECRET, SMTP_REQUIRE_TLS: 'true' })
        .SMTP_REQUIRE_TLS,
    ).toBe(true);
  });

  it('treats SMTP_SECURE="true" as boolean true', () => {
    expect(
      validateEnv({ ...WITH_SECRET, SMTP_SECURE: 'true' }).SMTP_SECURE,
    ).toBe(true);
  });

  it('requires JWT_ACCESS_SECRET (no default — app must refuse to start)', () => {
    const { JWT_ACCESS_SECRET, ...rest } = process.env;
    void JWT_ACCESS_SECRET;
    expect(() => validateEnv(rest)).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('applies auth defaults when only the secret is set', () => {
    const env = validateEnv({ JWT_ACCESS_SECRET: 'x'.repeat(32) });
    expect(env.JWT_ACCESS_TTL).toBe('15m');
    expect(env.REFRESH_TTL_STAFF_DAYS).toBe(7);
    expect(env.REFRESH_TTL_BUYER_DAYS).toBe(30);
  });

  describe('invoice issuer block', () => {
    it('boots in dev without issuer data (mail then goes without the PDF)', () => {
      const env = validateEnv({ ...WITH_SECRET });
      expect(env.INVOICE_ISSUER_NAME).toBeUndefined();
      expect(env.INVOICE_ISSUER_ADDRESS).toBeUndefined();
      expect(env.INVOICE_ISSUER_REG_NUMBER).toBeUndefined();
      expect(env.INVOICE_ISSUER_PIB).toBeUndefined();
      expect(env.INVOICE_ISSUER_BANK).toBeUndefined();
      expect(env.INVOICE_ISSUER_ACCOUNT).toBeUndefined();
    });

    it('defaults INVOICE_VAT_MODE to NONE and accepts nothing else yet', () => {
      expect(validateEnv({ ...WITH_SECRET }).INVOICE_VAT_MODE).toBe('NONE');
      expect(
        validateEnv({ ...WITH_SECRET, INVOICE_VAT_MODE: 'NONE' })
          .INVOICE_VAT_MODE,
      ).toBe('NONE');
      // Entering the VAT system is a FUTURE enum value pending the finance
      // decision (O4) — until then anything else must fail loudly.
      expect(() =>
        validateEnv({ ...WITH_SECRET, INVOICE_VAT_MODE: 'GROSS' }),
      ).toThrow(/INVOICE_VAT_MODE/);
    });

    it('passes issuer values through', () => {
      const env = validateEnv({
        ...WITH_SECRET,
        INVOICE_ISSUER_NAME: 'Klopino DOO Beograd',
        INVOICE_ISSUER_PIB: '112233445',
      });
      expect(env.INVOICE_ISSUER_NAME).toBe('Klopino DOO Beograd');
      expect(env.INVOICE_ISSUER_PIB).toBe('112233445');
    });
  });

  describe('production secret guard', () => {
    /** A fully-configured, secure production env: nothing left on a dev default. */
    const PROD_OK = {
      ...WITH_SECRET,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://app:s3cret@db.internal:5432/prod',
      STORAGE_PROVIDER: 's3',
      S3_ACCESS_KEY_ID: 'AKIAREALKEY',
      S3_SECRET_ACCESS_KEY: 'real-s3-secret-value',
      EMAIL_PROVIDER: 'smtp',
      SMTP_USER: 'postmaster@example.com',
      SMTP_PASS: 'real-smtp-password',
      INVOICE_ISSUER_NAME: 'Klopino DOO Beograd',
      INVOICE_ISSUER_ADDRESS: 'Bulevar oslobođenja 1, 11000 Beograd',
      INVOICE_ISSUER_REG_NUMBER: '21999999',
      INVOICE_ISSUER_PIB: '112233445',
      INVOICE_ISSUER_BANK: 'Banca Intesa a.d. Beograd',
      INVOICE_ISSUER_ACCOUNT: '160-0000000000000-00',
    };

    it('accepts production when every secret is real', () => {
      expect(() => validateEnv({ ...PROD_OK })).not.toThrow();
    });

    it('rejects production without the invoice issuer block (legal data is mandatory in prod)', () => {
      const { INVOICE_ISSUER_NAME, INVOICE_ISSUER_ACCOUNT, ...rest } = PROD_OK;
      void INVOICE_ISSUER_NAME;
      void INVOICE_ISSUER_ACCOUNT;
      expect(() => validateEnv({ ...rest })).toThrow(
        /INVOICE_ISSUER_NAME.*INVOICE_ISSUER_ACCOUNT/,
      );
    });

    it('still applies dev defaults outside production', () => {
      // Same dev-default DB url, but in development it is fine.
      expect(() =>
        validateEnv({ ...WITH_SECRET, NODE_ENV: 'development' }),
      ).not.toThrow();
    });

    it('refuses to boot production with RATE_LIMIT_DISABLED=true (e2e-only escape hatch)', () => {
      expect(() =>
        validateEnv({ ...PROD_OK, RATE_LIMIT_DISABLED: 'true' }),
      ).toThrow(/RATE_LIMIT_DISABLED/);
      expect(() =>
        validateEnv({ ...PROD_OK, RATE_LIMIT_DISABLED: 'false' }),
      ).not.toThrow();
    });

    it('rejects production using the dev-default DATABASE_URL', () => {
      expect(() =>
        validateEnv({
          ...PROD_OK,
          DATABASE_URL: 'postgres://klopino:klopino@localhost:5432/klopino',
        }),
      ).toThrow(/DATABASE_URL/);
    });

    it('rejects production missing DATABASE_URL entirely', () => {
      const { DATABASE_URL, ...rest } = PROD_OK;
      void DATABASE_URL;
      expect(() => validateEnv({ ...rest })).toThrow(/DATABASE_URL/);
    });

    it('rejects production reusing the dev-default MinIO creds (storage=s3)', () => {
      expect(() =>
        validateEnv({
          ...PROD_OK,
          S3_ACCESS_KEY_ID: 'minioadmin',
          S3_SECRET_ACCESS_KEY: 'minioadmin',
        }),
      ).toThrow(/S3_ACCESS_KEY_ID/);
    });

    it('refuses to boot production on the mock storage provider (public ingest endpoint)', () => {
      // The mock's dev-default S3 creds are NOT the complaint — the provider
      // choice itself is.
      expect(() =>
        validateEnv({
          ...PROD_OK,
          STORAGE_PROVIDER: 'mock',
          S3_ACCESS_KEY_ID: 'minioadmin',
          S3_SECRET_ACCESS_KEY: 'minioadmin',
        }),
      ).toThrow(/STORAGE_PROVIDER/);
      expect(() =>
        validateEnv({
          ...PROD_OK,
          STORAGE_PROVIDER: 'mock',
          S3_ACCESS_KEY_ID: 'minioadmin',
          S3_SECRET_ACCESS_KEY: 'minioadmin',
        }),
      ).not.toThrow(/S3_ACCESS_KEY_ID/);
    });

    it('refuses to boot production on the mock email provider (mail silently vanishes)', () => {
      expect(() => validateEnv({ ...PROD_OK, EMAIL_PROVIDER: 'mock' })).toThrow(
        /EMAIL_PROVIDER/,
      );
    });

    it('still boots dev and test on mock storage/email providers', () => {
      for (const NODE_ENV of ['development', 'test']) {
        expect(() =>
          validateEnv({
            ...WITH_SECRET,
            NODE_ENV,
            STORAGE_PROVIDER: 'mock',
            EMAIL_PROVIDER: 'mock',
          }),
        ).not.toThrow();
      }
    });

    it('rejects production with smtp provider but no SMTP creds', () => {
      const { SMTP_USER, SMTP_PASS, ...rest } = PROD_OK;
      void SMTP_USER;
      void SMTP_PASS;
      expect(() => validateEnv({ ...rest })).toThrow(/SMTP_USER/);
    });

    it('aggregates every offending var into one loud error', () => {
      expect(() =>
        validateEnv({
          JWT_ACCESS_SECRET: 'x'.repeat(32),
          NODE_ENV: 'production',
          STORAGE_PROVIDER: 's3',
          EMAIL_PROVIDER: 'smtp',
        }),
      ).toThrow(
        /DATABASE_URL.*S3_ACCESS_KEY_ID.*S3_SECRET_ACCESS_KEY.*SMTP_USER.*SMTP_PASS/,
      );
    });

    it('never leaks a secret value in the production error', () => {
      expect(() =>
        validateEnv({
          ...PROD_OK,
          DATABASE_URL: 'postgres://klopino:klopino@localhost:5432/klopino',
        }),
      ).not.toThrow(/klopino:klopino/);
    });
  });
});
