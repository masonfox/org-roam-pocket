import css from '@eslint/css';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import local from './eslint-rules/no-color-literals.js';

const CODE = ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'];
/** The only file allowed to define colors (theming spec, "No literal colors"). */
export const TOKEN_FILE = 'apps/web/src/styles/tokens.css';

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'coverage/**',
      'openspec/**',
      'fixtures/**',
      // Deliberate violations, linted only by apps/web/test/lint-colors.test.ts.
      'apps/web/test/lint-fixtures/**',
    ],
  },
  {
    files: CODE,
    extends: [js.configs.recommended, tseslint.configs.strict, tseslint.configs.stylistic],
  },
  {
    files: CODE,
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['apps/web/**/*.{js,jsx,ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  // Color literals: banned in all code and all CSS except the token file (task 3.4).
  {
    files: CODE,
    plugins: { local },
    rules: { 'local/no-color-literals': 'error' },
  },
  {
    // The rule's own test asserts on the literals it reports.
    files: ['apps/web/test/lint-colors.test.ts'],
    rules: { 'local/no-color-literals': 'off' },
  },
  {
    files: ['**/*.css'],
    ignores: [TOKEN_FILE],
    language: 'css/css',
    // Tailwind at-rules (@theme, @utility, @apply) are not standard CSS: parse tolerantly.
    languageOptions: { tolerant: true },
    plugins: { css, local },
    rules: { 'local/no-color-literals': 'error' },
  },
  { files: CODE, extends: [prettier] },
);
