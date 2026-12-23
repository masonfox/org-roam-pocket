# publish-push-retry

Card: t_9fd2a754. Disposition: proceed (scope set by the card).

## Acceptance criteria
- AC1: each GHCR push in `publish` is tried up to 3 times, 5s then 15s apart, and the step fails only if all fail.
- AC2: each attempt is logged.
- AC3: retrying is safe: the same local image is pushed, and `latest` is never pushed by a run whose commit no longer heads `main`.

## Test plan
| AC | Verification |
| --- | --- |
| AC1 | `scripts/ghcr-push.test.ts`: third-attempt success with sleeps 5, 15; failure after three |
| AC2 | `scripts/ghcr-push.test.ts`: attempt, warning and error lines |
| AC3 | `scripts/ghcr-push.test.ts`: main moves between attempts; head unreadable |

`publish` is skipped on pull requests, so the real GHCR push is first exercised by the push to `main` after merge.

Classification: internal (CI).
