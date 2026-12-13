import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { loadEnvFileIfPresent, resolveTestDatabaseUrl } from '@so/db/testing';

/**
 * E2E against REAL services: its own API instance (port 3100, mock storage)
 * and vite dev server (5175) — never the developer's running stack on
 * 3000/5173. Specs TRUNCATE between scenarios, so the database is the
 * validated TEST_DATABASE_URL (env or repo-root .env.test), never DATABASE_URL.
 */
loadEnvFileIfPresent(path.resolve(__dirname, '../../.env.test'));
const DB_URL = resolveTestDatabaseUrl();
const API_PORT = 3100;
const WEB_PORT = 5175;

// WSL/no-sudo machines: locally-extracted chromium system libs (see
// scripts/e2e-browser-deps.sh). CI installs real system deps instead.
const localLibs = path.resolve(__dirname, '../../.playwright-libs/usr/lib/x86_64-linux-gnu');
if (existsSync(localLibs)) {
  process.env.LD_LIBRARY_PATH = [localLibs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
}

export default defineConfig({
  testDir: './tests',
  // Specs share one database and TRUNCATE it — strictly sequential.
  workers: 1,
  fullyParallel: false,
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // The phase bar: a venue runs the whole day ONE-HANDED at 360px.
    viewport: { width: 360, height: 740 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node ../api/dist/src/main.js',
      port: API_PORT,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: 'test',
        PORT: String(API_PORT),
        DATABASE_URL: DB_URL,
        STORAGE_PROVIDER: 'mock',
        // The suite drives many REAL logins per minute from one IP — the
        // 5/min auth throttles would flake it. Production refuses this flag.
        RATE_LIMIT_DISABLED: 'true',
        CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
        // Test-only secret (32+ chars) — never a real deployment value.
        JWT_ACCESS_SECRET: 'e2e-only-secret-e2e-only-secret-e2e',
      },
    },
    {
      command: `pnpm --filter web exec vite --port ${WEB_PORT} --strictPort`,
      port: WEB_PORT,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        VITE_API_URL: `http://localhost:${API_PORT}`,
      },
    },
  ],
});
