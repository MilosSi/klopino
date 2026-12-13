// Reusable flat-config fragments enforcing the monorepo dependency direction
// (CLAUDE.md §3). Import and spread these into a package's eslint.config.
//
// Rule of the repo:
//   - the web app (and later mobile) consumes `@so/contracts` (+ `@so/ui`) ONLY
//   - it must NEVER import `@so/db` or `@so/domain`; the API exposes rules as data
//   - `@so/domain` imports nothing from the monorepo (it is pure TS)

/** Forbid frontends from reaching into the backend-only layers. */
export const noBackendImportsFromFrontend = {
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['@so/db', '@so/db/*'],
            message:
              'Frontends must not import @so/db. Only apps/api touches the database; consume data via the API.',
          },
          {
            group: ['@so/domain', '@so/domain/*'],
            message:
              'Frontends must not import @so/domain. The API exposes business rules as data (e.g. cancellableUntil).',
          },
        ],
      },
    ],
  },
};

/** Forbid the pure domain layer from importing anything else in the monorepo. */
export const noMonorepoImportsFromDomain = {
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['@so/*'],
            message:
              '@so/domain is pure: it must not import other monorepo packages (no I/O, no framework, no db).',
          },
        ],
      },
    ],
  },
};
