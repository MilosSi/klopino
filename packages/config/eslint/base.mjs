import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Paths nothing should ever lint. */
export const ignores = [
  '**/dist/**',
  '**/coverage/**',
  '**/node_modules/**',
  // CommonJS config shims (e.g. prettier.config.cjs) — not app code.
  '**/*.cjs',
];

/**
 * The repo-wide TypeScript rules (CLAUDE.md §4): structured logging only (no
 * console), no `any`, no non-null assertions. Exported on their own so the
 * Expo app can apply them on top of eslint-config-expo.
 */
export const sharedRules = {
  'no-console': 'error',
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-non-null-assertion': 'error',
  // `_`-prefixed args/vars/caught errors are intentionally unused (e.g. an
  // interface method that ignores a required parameter) — the convention
  // replaces scattered inline eslint-disable comments.
  '@typescript-eslint/no-unused-vars': [
    'error',
    {
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrorsIgnorePattern: '^_',
    },
  ],
};

/** `prettier` last to switch off formatting rules (Prettier owns formatting). */
export const baseConfig = tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  { rules: sharedRules },
);

export const nodeGlobals = {
  languageOptions: { globals: { ...globals.node } },
};

export const browserGlobals = {
  languageOptions: { globals: { ...globals.browser } },
};
