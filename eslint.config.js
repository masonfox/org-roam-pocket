import css from '@eslint/css';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import local from './eslint-rules/no-color-literals.js';

const CODE = ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'];
/**
 * The only files allowed to define colors (theming spec, "No literal colors"):
 * pocket's token file and the two files generated from palettes.json. The
 * palette source itself is JSON, which no rule reads.
 */
export const TOKEN_FILES = [
  'apps/web/src/styles/tokens.css',
  'apps/web/src/styles/themes.generated.css',
  'apps/web/src/styles/themes.generated.ts',
];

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
    ignores: TOKEN_FILES,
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
    ignores: TOKEN_FILES,
    language: 'css/css',
    // Tailwind at-rules (@theme, @utility, @apply) are not standard CSS: parse tolerantly.
    languageOptions: { tolerant: true },
    plugins: { css, local },
    rules: { 'local/no-color-literals': 'error' },
  },
  { files: CODE, extends: [prettier] },
);
