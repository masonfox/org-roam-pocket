## Why

`npx playwright install --with-deps` runs apt on the runner. When azure.archive.ubuntu.com is slow, `e2e` hits its 20-minute job limit (runs 51150194794 and 51164651619 attempt 1), `publish` is skipped and a version is never released (0.9.1).

## What Changes

- `e2e` and `web-shell` run their Playwright commands inside `mcr.microsoft.com/playwright:v<version>-noble`, pinned by digest, which holds the browsers and system packages.
- The image is pulled in its own step with an 8-minute limit and three attempts.
- A unit test fails when the image tag differs from the locked `@playwright/test` version.
- `web-shell` job limit goes from 15 to 20 minutes so a slow pull cannot cancel it.
- Version 0.11.1.

## Non-goals

- Test changes (the date-picker flake is a separate change), apt mirror changes, other jobs.

## Capabilities

### New Capabilities

### Modified Capabilities
- `ci-pipeline`: adds how the browser jobs get their browsers.
