import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Unit tests. Nest relies on emitted decorator metadata for DI; esbuild
// (Vitest's default transformer) does not emit it, swc does — hence unplugin-swc.
export default defineConfig({
  // Vitest 4 transforms with Oxc by default; disable it so swc (below) is the
  // sole transformer and decorator metadata is emitted.
  oxc: false,
  test: {
    globals: true,
    environment: 'node',
    root: './',
    include: ['src/**/*.spec.ts'],
    env: {
      JWT_ACCESS_SECRET: 'test-only-access-secret-0123456789-abcdef',
      // Force in-memory providers so tests never touch SMTP or S3.
      EMAIL_PROVIDER: 'mock',
      STORAGE_PROVIDER: 'mock',
    },
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/main.ts'],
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
