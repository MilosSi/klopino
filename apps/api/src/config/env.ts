import { z } from 'zod';

const csvToArray = (value: string): string[] =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

/** "" / "false" → off; "true" → trust all; digits → hop count; else verbatim. */
function parseTrustProxy(value: string): boolean | number | string {
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'false') return false;
  if (trimmed === 'true') return true;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

/**
 * Validated environment schema. The app refuses to start if this fails
 * (see validateEnv).
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  /** Comma-separated CORS origin allowlist, parsed into an array. */
  CORS_ORIGINS: z.string().default('').transform(csvToArray),
  /** Max request body size (e.g. "100kb", "1mb"). */
  BODY_LIMIT: z.string().default('100kb'),
  RATE_LIMIT_TTL_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_LIMIT: z.coerce.number().int().positive().default(100),
  /**
   * Kill switch for ALL rate limiting (global + per-route @Throttle) — an
   * e2e-only escape hatch: the Playwright suite drives many real logins per
   * minute from one IP and would trip the 5/min auth limits. Production
   * refuses to boot with this on (see productionSecretIssues).
   */
  RATE_LIMIT_DISABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  /**
   * Express `trust proxy` setting. Off by default: without it req.ip is
   * the socket address, so behind a reverse proxy the IP allowlist and rate
   * limiter would see the proxy's IP (or trust a spoofed X-Forwarded-For if
   * blindly enabled). Set per deployment topology: a hop count ("1"), a named
   * range ("loopback"), or a CIDR list ("10.0.0.0/8").
   */
  TRUST_PROXY: z.string().default('').transform(parseTrustProxy),

  // --- Observability ---
  /**
   * Sentry DSN. Unset = Sentry off (errors go to pino only). NOTE: main.ts
   * reads this from process.env BEFORE validation — the SDK must init before
   * the Nest app exists — so this entry only documents/types it for the rest
   * of the app; keep the two in sync by name.
   */
  SENTRY_DSN: z.string().optional(),
  // 'staging' | 'production' — set by the deploy env templates; falls back to
  // NODE_ENV in main.ts (read raw there, like the DSN).
  SENTRY_ENVIRONMENT: z.string().optional(),

  // --- Auth ---
  /** HS256 secret for the access JWT — REQUIRED, no default (app must not boot unconfigured). */
  JWT_ACCESS_SECRET: z.string().min(32),
  /** Access token lifetime (jsonwebtoken `expiresIn` string). */
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_STAFF_DAYS: z.coerce.number().int().positive().default(7),
  REFRESH_TTL_BUYER_DAYS: z.coerce.number().int().positive().default(30),
  /** Cookie flags for staff sessions. */
  COOKIE_SECURE: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),
  COOKIE_DOMAIN: z.string().optional(),

  // --- Account recovery ---
  /** Web origin the reset link points at: `${WEB_BASE_URL}/reset-password?token=…`. */
  WEB_BASE_URL: z.string().default('http://localhost:5173'),
  /** Reset-token lifetime (default 1h). */
  PASSWORD_RESET_TTL_MS: z.coerce.number().int().positive().default(3_600_000),
  /** Max forgot-password requests per email within the window. */
  PASSWORD_RESET_REQUEST_LIMIT: z.coerce.number().int().positive().default(5),
  PASSWORD_RESET_REQUEST_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(3_600_000),

  // --- Buyer email verification ---
  /** Verification-link lifetime (default 24h — longer than a reset link). */
  EMAIL_VERIFICATION_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(86_400_000),
  /** Max verification (re)sends per email within the window. */
  EMAIL_VERIFICATION_REQUEST_LIMIT: z.coerce
    .number()
    .int()
    .positive()
    .default(5),
  EMAIL_VERIFICATION_REQUEST_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(3_600_000),

  // --- Infra (defaults point at the local docker-compose services) ---
  DATABASE_URL: z
    .string()
    .default('postgres://klopino:klopino@localhost:5432/klopino'),

  // --- Infra providers: which implementation each facade uses.
  // Adding a provider = a new enum value + a registry entry in the module. ---
  /** `smtp` hits Mailpit locally / Mailgun SMTP on prod; `mock` in tests. */
  EMAIL_PROVIDER: z.enum(['mock', 'smtp']).default('smtp'),
  /** `s3` hits MinIO locally / DigitalOcean Spaces on prod; `mock` in tests. */
  STORAGE_PROVIDER: z.enum(['mock', 's3']).default('s3'),
  /** `expo` hits Expo's push API (no key needed); `mock` in dev/tests — real
   * delivery only reaches devices with an EAS build anyway. */
  PUSH_PROVIDER: z.enum(['mock', 'expo']).default('mock'),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  /** Set for authenticated SMTP (Mailgun); unset for Mailpit (no auth). */
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** TLS on connect. Mailpit: false. "true" => true. */
  SMTP_SECURE: z
    .string()
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * With SMTP_SECURE=false (port 587), refuse to send unless the server
   * upgrades to STARTTLS — credentials never travel in clear text. Mailpit
   * has no TLS, so this stays off locally; deploy templates turn it on.
   */
  SMTP_REQUIRE_TLS: z
    .string()
    .default('false')
    .transform((value) => value === 'true'),
  /** RFC 5322 From header for outbound mail. */
  EMAIL_FROM: z.string().default('Klopino <no-reply@klopino.example>'),

  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY_ID: z.string().default('minioadmin'),
  S3_SECRET_ACCESS_KEY: z.string().default('minioadmin'),
  S3_BUCKET: z.string().default('klopino'),
  /** MinIO needs path-style addressing; real S3 does not. "false" => false. */
  S3_FORCE_PATH_STYLE: z
    .string()
    .default('true')
    .transform((value) => value !== 'false'),
  /** Presigned URL lifetime (seconds). */
  S3_PRESIGN_TTL_S: z.coerce.number().int().positive().default(900),

  // --- Admin ---
  /** Comma-separated IP allowlist for admin routes. Empty/unset = off (no restriction). */
  ADMIN_IP_ALLOWLIST: z.string().default('').transform(csvToArray),

  // --- Invoice issuer (the platform's legal data on the PDF) ---
  // Config, not code: the legal entity can change without a release. All six
  // are optional in dev/test (dev placeholders in .env are fine; when any is
  // missing the issue mail goes WITHOUT the PDF + a warn log) and MANDATORY in
  // production — enforced below next to the secret guard.
  INVOICE_ISSUER_NAME: z.string().optional(),
  INVOICE_ISSUER_ADDRESS: z.string().optional(),
  /** Matični broj. */
  INVOICE_ISSUER_REG_NUMBER: z.string().optional(),
  INVOICE_ISSUER_PIB: z.string().optional(),
  INVOICE_ISSUER_BANK: z.string().optional(),
  /** Broj računa for incoming payments (the PDF's payment instructions). */
  INVOICE_ISSUER_ACCOUNT: z.string().optional(),
  /**
   * VAT mode of the platform's invoices. `NONE` = the company is outside the
   * VAT system: the PDF carries the član 33 clause and NO VAT columns.
   * Entering the VAT system is a FUTURE enum value (gross vs. net pricing is a
   * finance decision, O4); until that decision lands, only NONE.
   */
  INVOICE_VAT_MODE: z.enum(['NONE']).default('NONE'),

  // --- Partner leads (public /partneri lead form) ---
  /**
   * Ops inbox the partner-lead notification mail goes to. Not a secret (unlike
   * JWT_ACCESS_SECRET) and the real value is already known and correct for
   * every environment, so it carries a default rather than forcing every env
   * consumer (tests included) to set it explicitly — still validated as an
   * email so a bad override fails loudly at boot.
   */
  PARTNER_LEAD_EMAIL: z.email().default('partneri@klopino.example'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Dev-default values that are convenient locally but MUST NOT survive into
 * production. Booting prod on any of these is a security defect (a known
 * credential reaching a real deployment), so the production guard below rejects
 * them. Keep in sync with the `.default(...)` calls above.
 */
const DEV_DEFAULTS = {
  DATABASE_URL: 'postgres://klopino:klopino@localhost:5432/klopino',
  S3_ACCESS_KEY_ID: 'minioadmin',
  S3_SECRET_ACCESS_KEY: 'minioadmin',
} as const;

/**
 * Reads a raw env var as a trimmed string, or undefined when absent/blank.
 * Operates on the RAW input (pre-parse) so we can tell "explicitly set" from
 * "fell back to a default".
 */
function rawStr(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Production hardening: in production every security-sensitive var must be
 * EXPLICITLY set and must NOT equal its dev default (CLAUDE.md: "app refuses to
 * start on missing config"). Returns the list of offending var names (empty in
 * dev/test, or when prod is correctly configured). Never returns values — only
 * names — so nothing secret can leak into the boot error.
 */
function productionSecretIssues(raw: Record<string, unknown>): string[] {
  if (rawStr(raw, 'NODE_ENV') !== 'production') return [];

  const issues: string[] = [];

  // Always-required: DB connection string must be real (not the docker default).
  const dbUrl = rawStr(raw, 'DATABASE_URL');
  if (!dbUrl || dbUrl === DEV_DEFAULTS.DATABASE_URL)
    issues.push('DATABASE_URL');

  // JWT signing secret has no schema default, but a prod deploy that omits it
  // is exactly the failure we want to catch loudly — require it explicitly.
  if (!rawStr(raw, 'JWT_ACCESS_SECRET')) issues.push('JWT_ACCESS_SECRET');

  // The rate-limit kill switch is an e2e-only escape hatch — a production
  // deploy that disables throttling has no brute-force protection on auth.
  if (rawStr(raw, 'RATE_LIMIT_DISABLED') === 'true') {
    issues.push('RATE_LIMIT_DISABLED');
  }

  // Mock providers are dev/test stand-ins — a production boot on them is a
  // misconfig (mock storage even exposes a public ingest endpoint, and mock
  // email silently swallows verification/reset/invoice mail). PUSH_PROVIDER's
  // mock default is deliberate until EAS lands.
  if (rawStr(raw, 'STORAGE_PROVIDER') === 'mock')
    issues.push('STORAGE_PROVIDER');
  if (rawStr(raw, 'EMAIL_PROVIDER') === 'mock') issues.push('EMAIL_PROVIDER');

  // S3/MinIO creds only matter when the real storage provider is selected.
  if (rawStr(raw, 'STORAGE_PROVIDER') === 's3') {
    const keyId = rawStr(raw, 'S3_ACCESS_KEY_ID');
    if (!keyId || keyId === DEV_DEFAULTS.S3_ACCESS_KEY_ID) {
      issues.push('S3_ACCESS_KEY_ID');
    }
    const secret = rawStr(raw, 'S3_SECRET_ACCESS_KEY');
    if (!secret || secret === DEV_DEFAULTS.S3_SECRET_ACCESS_KEY) {
      issues.push('S3_SECRET_ACCESS_KEY');
    }
  }

  // SMTP creds only matter when real SMTP is selected (Mailpit needs no auth).
  if (rawStr(raw, 'EMAIL_PROVIDER') === 'smtp') {
    if (!rawStr(raw, 'SMTP_USER')) issues.push('SMTP_USER');
    if (!rawStr(raw, 'SMTP_PASS')) issues.push('SMTP_PASS');
  }

  // Invoice issuer block: not secrets, but legally mandatory on every
  // issued PDF — a production deploy without them would silently ship issue
  // mail with no invoice attached, so it fails the boot just as loudly.
  for (const key of [
    'INVOICE_ISSUER_NAME',
    'INVOICE_ISSUER_ADDRESS',
    'INVOICE_ISSUER_REG_NUMBER',
    'INVOICE_ISSUER_PIB',
    'INVOICE_ISSUER_BANK',
    'INVOICE_ISSUER_ACCOUNT',
  ]) {
    if (!rawStr(raw, key)) issues.push(key);
  }

  return issues;
}

/**
 * Validates raw env into a typed config. Throws an error that names the
 * offending keys (never their values — no secret leak) so the app fails fast
 * and loud on misconfiguration.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const keys = [
      ...new Set(
        result.error.issues.map((issue) => issue.path.join('.') || '(root)'),
      ),
    ].join(', ');
    throw new Error(`Invalid environment configuration. Check: ${keys}`);
  }

  // Production must supply real secrets — never the dev defaults. This runs
  // after schema parsing so a prod boot fails loudly listing every offender.
  const insecure = productionSecretIssues(raw);
  if (insecure.length > 0) {
    throw new Error(
      `Insecure production configuration: the following vars must be set to ` +
        `real (non-default) values in production: ${insecure.join(', ')}`,
    );
  }

  lastValidated = result.data;
  return result.data;
}

let lastValidated: Env | undefined;

/**
 * The env object from the most recent {@link validateEnv} call — i.e. the one
 * ConfigModule.forRoot validated at boot. main.ts must use THIS, not
 * re-validate process.env: @nestjs/config writes only string/boolean/number
 * values back to process.env, so transformed values (CORS_ORIGINS is an array)
 * are silently dropped by a process.env round-trip.
 */
export function validatedEnv(): Env {
  if (!lastValidated) {
    throw new Error(
      'validatedEnv() called before validateEnv — ConfigModule has not booted yet',
    );
  }
  return lastValidated;
}
