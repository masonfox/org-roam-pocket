## Why

A CI run took 12 to 15 minutes, almost all of it in the two browser jobs: `e2e` (739 Playwright tests on one worker) and `web-shell` (13 screenshot scripts in a row).

## What Changes

- `e2e-shard` runs the suite on five runners: two lanes split `a11y.spec.ts` (about half of the test time) by test, three lanes split every other file. `e2e` becomes the required gate over them.
- `web-shell-shard` runs the screenshot scripts in three groups, listed once in `apps/web/package.json`. `web-shell` becomes the gate over them.
- `publish.needs` is unchanged: its `e2e` and `web-shell` entries are now the gates.

No app, test or harness code changes, and no version bump.

## Capabilities

- Modified: `ci-pipeline`
