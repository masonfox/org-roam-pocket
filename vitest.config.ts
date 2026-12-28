import { defineConfig } from 'vitest/config';
import { buildDefines } from './apps/web/build-info';

export default defineConfig({
  // The build's version and commit (pocket-real-version), as the web build stamps them.
  define: buildDefines(),
  test: {
    // Web component tests are .tsx and opt into jsdom with a `@vitest-environment` docblock.
    include: ['**/*.test.ts', '**/*.test.tsx'],
    // .multi-review/ holds a local review's scratch repros (git-ignored), not tests of this tree.
    exclude: ['**/node_modules/**', '**/dist/**', '**/.multi-review/**'],
    // jsdom has no layout engine: Range (unlike Element) has no
    // getClientRects/getBoundingClientRect at all, which CodeMirror calls on
    // a measuring rAF — flaking jsdom suites with an uncaught TypeError once
    // that frame outlives the test. Self-guarded (checks `Range` exists), so
    // node-environment tests import it as a no-op.
    setupFiles: ['./apps/web/src/test-setup/jsdom-polyfills.ts'],
    // The git integration tests spawn many git processes (slow on Windows).
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
