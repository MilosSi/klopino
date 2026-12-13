/* eslint-disable no-console -- dev script, console is its UI (dev-data pattern) */
/**
 * Dev-only: run the REAL monthly invoice generation for a given period —
 * exactly what the 1st-of-month cron does, so the Fakture desk has data to
 * test without waiting for midnight. Uses the actual InvoiceService (no
 * duplicated billing math); idempotent (upserts DRAFTs, never touches ISSUED).
 *
 * Run (repo root): pnpm exec tsx --tsconfig apps/api/tsconfig.json scripts/dev-generate-invoices.ts 2026-06
 */
import type { PinoLogger } from 'nestjs-pino';
import { InvoiceService } from '../apps/api/src/billing/invoice.service';
import { createDbClient } from '../packages/db/src/client';
import { resolveDevDatabaseUrl } from '../packages/db/src/testing';

const consoleLogger = {
  setContext: () => undefined,
  trace: console.debug,
  debug: console.debug,
  info: (obj: unknown, msg?: string) => {
    console.log(msg ?? '', obj);
  },
  warn: (obj: unknown, msg?: string) => {
    console.warn(msg ?? '', obj);
  },
  error: (obj: unknown, msg?: string) => {
    console.error(msg ?? '', obj);
  },
} as unknown as PinoLogger;

async function main() {
  const period = process.argv[2];
  if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    console.error('usage: tsx dev-generate-invoices.ts YYYY-MM');
    process.exit(1);
  }
  const db = createDbClient(resolveDevDatabaseUrl());
  const invoices = new InvoiceService(db, consoleLogger);
  const result = await invoices.generateDraftFor(period);
  console.log(`dev invoice generation for ${period}:`, result);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
