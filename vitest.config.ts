import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Web component tests are .tsx and opt into jsdom with a `@vitest-environment` docblock.
    include: ['**/*.test.ts', '**/*.test.tsx'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // The git integration tests spawn many git processes (slow on Windows).
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
