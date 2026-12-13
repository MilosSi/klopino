import { defineConfig } from 'drizzle-kit';

// Self-contained on purpose: the API image runs `drizzle-kit migrate` with only
// src/schema/ shipped next to this file. The fallback is the local compose
// database (same value as LOCAL_DEV_DATABASE_URL in src/testing.ts).
export default defineConfig({
  schema: './src/schema/index.ts',
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://klopino:klopino@localhost:5432/klopino',
  },
});
