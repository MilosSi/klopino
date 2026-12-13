// Flat ESLint config for the Expo app: eslint-config-expo for React Native,
// plus the repo-wide TypeScript rules and the frontend dependency direction
// shared with the rest of the monorepo. `pnpm lint` at the root runs it.
import { sharedRules } from '@so/config/eslint/base.mjs';
import { noBackendImportsFromFrontend } from '@so/config/eslint/dependency-direction.mjs';
import expoConfig from 'eslint-config-expo/flat.js';

export default [
  ...expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'expo-env.d.ts'],
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      ...sharedRules,
      ...noBackendImportsFromFrontend.rules,
      // Workspace packages resolve to their build output, which does not exist
      // before `pnpm build`; TypeScript already checks these imports.
      'import/no-unresolved': ['error', { ignore: ['^@so/'] }],
    },
  },
];
