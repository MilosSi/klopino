import { baseConfig, browserGlobals, ignores, nodeGlobals } from '@so/config/eslint/base.mjs';
import {
  noBackendImportsFromFrontend,
  noMonorepoImportsFromDomain,
} from '@so/config/eslint/dependency-direction.mjs';
import { reactConfig } from '@so/config/eslint/react.mjs';

// Single source of lint truth for the whole monorepo. Run via `pnpm lint`.
export default [
  // apps/mobile is a React Native / Expo app — it lints with its own config
  // (eslint-config-expo + the shared rules from @so/config), which `pnpm lint`
  // runs after this one.
  // apps/website's `build/` and `.react-router/` are gitignored, generated
  // output (prerendered/bundled JS, typegen) — not source we own either.
  {
    ignores: [
      ...ignores,
      'apps/mobile/**',
      'docs/design_handoff_*/**',
      'apps/website/build/**',
      'apps/website/.react-router/**',
    ],
  },
  ...baseConfig,

  // Node code: the API and all shared packages.
  { files: ['apps/api/**/*.ts', 'packages/**/*.ts'], ...nodeGlobals },

  // Web app + website: browser globals + React rules.
  { files: ['apps/web/**/*.{ts,tsx}', 'apps/website/**/*.{ts,tsx}'], ...browserGlobals },
  ...reactConfig.map((config) => ({
    files: ['apps/web/**/*.{ts,tsx}', 'apps/website/**/*.{ts,tsx}'],
    ...config,
  })),

  // React Router route modules (and the seo.tsx helper they call into)
  // legitimately export non-component values alongside the default
  // component export — that's the framework's HMR-aware convention
  // (see eslint-plugin-react-refresh's own Remix/Next config examples),
  // not a fast-refresh hazard.
  {
    files: [
      'apps/website/app/routes/**/*.tsx',
      'apps/website/app/root.tsx',
      'apps/website/app/seo.tsx',
    ],
    rules: {
      'react-refresh/only-export-components': [
        'error',
        {
          allowConstantExport: true,
          allowExportNames: ['meta', 'links', 'headers', 'loader', 'action', 'pageMeta'],
        },
      ],
    },
  },

  // Dependency direction (CLAUDE.md §3).
  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/website/**/*.{ts,tsx}'],
    rules: noBackendImportsFromFrontend.rules,
  },
  {
    files: ['packages/domain/**/*.ts'],
    rules: noMonorepoImportsFromDomain.rules,
  },

  // CI / tooling / ops scripts run on Node and legitimately use the console.
  {
    files: [
      'scripts/**/*.{js,mjs}',
      'apps/website/scripts/**/*.mjs',
      'deploy/scripts/**/*.mjs',
      'apps/e2e/load/**/*.mjs',
    ],
    ...nodeGlobals,
    rules: { 'no-console': 'off' },
  },
];
