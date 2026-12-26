/**
 * The Playwright suite (`npm run e2e`, CI jobs `e2e-shard`): the built app in
 * Chromium against the real API over a temporary local bare remote. Batch 13
 * adds the accessibility, layout and keyboard tests and the smoke path
 * (e2e/a11y.spec.ts, e2e/smoke.spec.ts); batch 11 adds the offline tests. One
 * worker: the tests share no state, but each file starts an API, a git remote
 * and a preview server.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  timeout: 180_000,
  // Real git behind every write (a commit and a push): a generous ceiling, never a wait.
  expect: { timeout: 30_000 },
  use: {
    ...devices['Desktop Chrome'],
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    // Off: recording a trace slowed the CI `e2e` job. A failed run keeps the
    // screenshot and error-context.md (ci.yml); the e2e-repeat workflow
    // records full traces of one spec.
    trace: 'off',
  },
});
