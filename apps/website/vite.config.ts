import { defineConfig } from 'vite';
import { reactRouter } from '@react-router/dev/vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [reactRouter(), tailwindcss()],
  // @so/contracts is a CJS workspace package; without pre-bundling, the dev
  // server ships its raw CommonJS to the browser and the page dies with
  // "exports is not defined" (production builds are unaffected — rollup
  // converts CJS). Same treatment as apps/web: `force: true` re-optimizes on
  // every dev start because the deps cache hashes the lockfile, not workspace
  // dist contents — without it a rebuilt contracts package serves STALE
  // schemas. Costs ~0.5s per start.
  optimizeDeps: {
    include: ['@so/contracts'],
    force: true,
  },
  // The react-router dev server ALSO renders routes through Vite's SSR module
  // runner (even with ssr:false, dev rendering is server-driven). Linked
  // workspace packages are inlined into that runner by default, and inlining
  // evaluates contracts' CJS dist as ESM -> "exports is not defined" (the
  // stack shows src/ paths only because of sourcemaps). Keeping the package
  // external makes Node require() the CJS dist natively. Production builds
  // are unaffected either way.
  ssr: {
    external: ['@so/contracts'],
  },
  // Pinned ports so the site always lives at a known address (and CORS_ORIGINS
  // in apps/api/.env can list them once): dev = 5174 (5173 belongs to apps/web),
  // preview of the prerendered build = 4173. strictPort fails loudly instead of
  // silently hopping to a free port.
  server: { port: 5174, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
