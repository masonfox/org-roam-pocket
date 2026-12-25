## Why

Flaky e2e tests reproduce in CI's runner and Playwright image, and until now there was no way to run one there many times without pushing commits or using other hardware.

## What Changes

- A manually run workflow, `e2e-repeat`, repeats one spec N times in the CI `e2e` job's image and build, with no retries, and reports "N failed / M runs" with the report and failure traces as an artifact.
- It is read-only: no publish, push or cache write.

## Capabilities

### Modified Capabilities

- `ci-pipeline`: adds "Repeat one e2e test on demand".

## Impact

`.github/workflows/e2e-repeat.yml`, `scripts/e2e-repeat.mjs` (with types and tests), README. No app code; `ci.yml` is unchanged.
