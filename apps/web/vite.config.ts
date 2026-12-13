/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // @so/contracts is a CJS workspace package; force vite to pre-bundle it so
  // named exports always resolve. `force: true` re-optimizes on EVERY dev
  // start — the deps cache hashes the lockfile, not workspace dist contents,
  // so without it a rebuilt contracts package keeps serving STALE schemas
  // (validation rules silently missing in the browser). Costs ~0.5s per start.
  optimizeDeps: {
    include: ['@so/contracts'],
    force: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: true,
  },
});
