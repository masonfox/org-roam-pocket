/**
 * Batch 11: the offline Playwright tests (`npm run e2e`): the built app with
 * its service worker, in Chromium, with the network switched off. Each spec
 * starts its own harness (e2e/harness.ts). One worker: the tests share no
 * state, but each starts an API, a git remote and a preview server.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  timeout: 180_000,
  // Real git behind every write (a commit and a push): a generous ceiling, never a wait.
  expect: { timeout: 30_000 },
  use: {
    ...devices['Desktop Chrome'],
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
  },
});
