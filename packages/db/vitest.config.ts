import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { loadEnvFileIfPresent } from './src/testing';

// DB-gated specs read TEST_DATABASE_URL (never DATABASE_URL) from the
// environment or the repo-root .env.test.
loadEnvFileIfPresent(path.resolve(__dirname, '../../.env.test'));

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // DB-gated specs share one test database and reset it — run files serially.
    fileParallelism: false,
  },
});
