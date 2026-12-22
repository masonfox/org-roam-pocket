# Decision: run the browser jobs in the Playwright image

Disposition: proceed. Card t_b1cfee0a.

## Choice

Containerize, not cache. A `~/.cache/ms-playwright` cache saves the browser download only; the slow part is apt (`--with-deps`), which a browser cache does not cover, and caching apt state is fragile. The image needs no apt at all.

The runner's Node (`.nvmrc`) is mounted into the container and put first on `PATH`, so the suite runs on the same Node major as before and as production; the image ships a newer one.

The container uses the runner's network, as the suite did before: in a bridge network `localhost` resolved differently for the preview server and Node's `fetch`, and three `sidebar-rail` tests failed (run 51175049123).

`docker run` in steps, not a job-level `container:`, because the runner's container start takes no step time limit and no retry policy of ours.

Cache key: none. The equivalent is the image reference: tag = locked `@playwright/test` version (checked by `unit`), digest = exact bytes. Hosted runners keep no images, so every run is a cold pull from MCR; there is no separate warm case.

## Acceptance criteria

- AC1: The browser install is containerized; no apt or browser download in `e2e` or `web-shell`.
- AC2: The pull step has a step-level time limit and retries.
- AC3: `e2e` completes well under 20 minutes, on repeated runs.
- AC4: The PR description documents the image reference choice (the cache key equivalent).
- AC5: After merge, a `main` push run is green and `publish` is not skipped.

## Test plan

| id | Verification |
|---|---|
| AC1 | `scripts/ci-checks.test.ts` "browser jobs pull the image under a step time limit and install nothing", and the PR run's step list |
| AC2 | same test (time limit); `scripts/playwright-container.test.ts` (retries) |
| AC3 | two PR CI runs on the same head, step timings recorded in the PR |
| AC4 | PR body section "Image reference (cache key)" |
| AC5 | manual, by whoever merges: `gh run list --branch main`, expect `publish` success and release v0.11.1 |

## Risks

- Fonts and environment differ from the runner image, so layout assertions could move: the PR run shows it.
- An MCR outage fails the pull after three attempts, visibly, within 8 minutes.
