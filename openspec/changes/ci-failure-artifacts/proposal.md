## Why
`apps/web/e2e/settings-reorg.spec.ts` (WebKit) timed out once in CI (run 51709674055, attempt 1). The job log named a screenshot and `error-context.md`, but the job uploaded nothing, so the cause could not be determined.

## What Changes
- A failed `e2e` job uploads `apps/web/test-results/` as an artifact, kept 14 days.
- The artifact holds each failed test's screenshot and `error-context.md`. This job records no trace; the `e2e-repeat` workflow does.

`web-shell` is unchanged: it runs screenshot scripts with the Playwright library, not the test runner, and writes no `test-results/`. No timeout or retry changes.

## Capabilities
- Modified: `ci-pipeline`
