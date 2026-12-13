import { defineConfig } from 'vitest/config';

// Pure TS — no decorators, so Vitest's default transform is fine (no swc needed).
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      reporter: ['text-summary'],
      // Set at the measured level, so a change that drops coverage fails the
      // build. The remaining gaps are mostly exhaustive-switch fallbacks.
      thresholds: { statements: 98, branches: 96, functions: 99, lines: 97 },
    },
  },
});
