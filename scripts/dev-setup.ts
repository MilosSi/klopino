/**
 * One-command local setup: `pnpm dev:setup` from the repository root (it builds
 * the shared packages first, then runs this script).
 *
 * Safe to run again at any time. It never overwrites a file or deletes data:
 *   1. copies apps/api/.env and .env.test from their examples if they are missing;
 *   2. starts the docker-compose services (Postgres, Mailpit, MinIO) and waits for them;
 *   3. applies database migrations to the development database;
 *   4. seeds demo data only when the development database has no chains yet.
 *
 * Runs from packages/db (see the root package.json), so paths below are
 * relative to the repository root computed from this file.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { count } from 'drizzle-orm';
import { createDbClient } from '../packages/db/src/client';
import { chains } from '../packages/db/src/schema';
import { resolveDevDatabaseUrl } from '../packages/db/src/testing';

const ROOT = resolve(__dirname, '..');

function step(title: string): void {
  process.stdout.write(`\n▸ ${title}\n`);
}

function run(command: string, args: string[], cwd = ROOT): void {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    process.stderr.write(`\n✗ ${command} ${args.join(' ')} failed (exit ${result.status})\n`);
    process.exit(result.status ?? 1);
  }
}

function copyIfMissing(example: string, target: string): void {
  const from = join(ROOT, example);
  const to = join(ROOT, target);
  if (existsSync(to)) {
    process.stdout.write(`  ${target} exists, left as is\n`);
    return;
  }
  copyFileSync(from, to);
  process.stdout.write(`  created ${target} from ${example}\n`);
}

async function databaseHasChains(): Promise<boolean> {
  const db = createDbClient(resolveDevDatabaseUrl(), { max: 1 });
  try {
    const [row] = await db.select({ value: count() }).from(chains);
    return (row?.value ?? 0) > 0;
  } finally {
    await db.$client.end();
  }
}

async function main(): Promise<void> {
  step('Environment files');
  copyIfMissing('apps/api/.env.example', 'apps/api/.env');
  copyIfMissing('.env.test.example', '.env.test');

  step('Local services (docker compose)');
  // `--wait` only for the long-running services: the one-shot bucket init
  // container exits when done, which `--wait` would report as a failure.
  run('docker', ['compose', 'up', '-d']);
  run('docker', ['compose', 'up', '-d', '--wait', 'postgres', 'mailpit', 'minio']);

  step('Migrations (development database)');
  run('pnpm', ['--filter', '@so/db', 'db:migrate']);

  step('Demo data');
  if (await databaseHasChains()) {
    process.stdout.write('  the database already has data, seeding skipped\n');
  } else {
    run('pnpm', ['--filter', '@so/db', 'db:seed']);
    run('pnpm', ['--filter', '@so/db', 'exec', 'tsx', '../../scripts/dev-data.ts']);
    run('pnpm', ['--filter', '@so/db', 'exec', 'tsx', '../../scripts/demo-website-seed.ts']);
  }

  process.stdout.write(
    [
      '',
      'Ready. Start the API and the web apps with `pnpm dev`, the buyer app with',
      '`pnpm --filter @so/mobile start`. Demo accounts are listed in README.md.',
      '',
    ].join('\n'),
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exit(1);
});
