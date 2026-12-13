import path from 'node:path';
import { loadEnvFileIfPresent, resolveTestDatabaseUrl } from '@so/db/testing';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// End-to-end tests (boot the Nest app, hit HTTP). Same swc transform so DI
// decorator metadata is emitted.
//
// The app under test reads DATABASE_URL, so it is always overridden here and
// never inherited from apps/api/.env: DB-gated suites (RUN_DB_TESTS=1) get the
// validated TEST_DATABASE_URL; every other suite gets an address nothing
// listens on, so an accidental query fails instead of touching a real database.
loadEnvFileIfPresent(path.resolve(__dirname, '../../.env.test'));
const appEnv: Record<string, string | undefined> = {};
loadEnvFileIfPresent(path.resolve(__dirname, '.env'), appEnv);
const DATABASE_URL = process.env.RUN_DB_TESTS
  ? resolveTestDatabaseUrl({
      ...process.env,
      // Compare against the dev database the app would otherwise use.
      DATABASE_URL: process.env.DATABASE_URL ?? appEnv.DATABASE_URL,
    })
  : 'postgres://no-db@127.0.0.1:9/db_tests_disabled_test';

export default defineConfig({
  oxc: false,
  test: {
    globals: true,
    environment: 'node',
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    // DB e2e tests share one Postgres database; running files in parallel lets
    // one suite's TRUNCATE wipe another's rows mid-flight. Run them serially.
    fileParallelism: false,
    env: {
      DATABASE_URL,
      JWT_ACCESS_SECRET: 'test-only-access-secret-0123456789-abcdef',
      // supertest uses plain HTTP; Secure cookies would never be sent back.
      COOKIE_SECURE: 'false',
      // Pinned (not left to the env schema default): the rememberMe e2e cases
      // assert a hardcoded Max-Age=604800 (7 days) on the refresh cookie — a
      // future default bump in config/env.ts must not silently desync them.
      REFRESH_TTL_STAFF_DAYS: '7',
      // Force in-memory providers so e2e never touches SMTP or S3.
      EMAIL_PROVIDER: 'mock',
      STORAGE_PROVIDER: 'mock',
      // Invoice issuer block — the PDF/attachment tests need a complete
      // config; the empty-config path has its own spec that deletes these.
      INVOICE_ISSUER_NAME: 'Klopino DOO Beograd (TEST)',
      INVOICE_ISSUER_ADDRESS: 'Bulevar oslobođenja 1, 11000 Beograd',
      INVOICE_ISSUER_REG_NUMBER: '21999999',
      INVOICE_ISSUER_PIB: '112233445',
      INVOICE_ISSUER_BANK: 'Demo banka a.d. Beograd',
      INVOICE_ISSUER_ACCOUNT: '160-0000000000000-00',
      // Partner-lead intake — set explicitly for clarity even
      // though the schema already carries this as its default value.
      PARTNER_LEAD_EMAIL: 'partneri@klopino.example',
    },
  },
  plugins: [
    swc.vite({
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
});
