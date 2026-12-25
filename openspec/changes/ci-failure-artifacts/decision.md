# ci-failure-artifacts

Card: t_301c93ed. Disposition: proceed (scope set by the card).

## Acceptance criteria
- AC1: a failed `e2e` job offers a downloadable artifact holding the failed test's screenshot and `error-context.md`, including for a WebKit page the spec opens itself.
- AC2: the artifact is kept 14 days, and a re-run does not collide with an earlier attempt's.
- AC3: the `e2e` job records no trace, so collecting evidence does not noticeably slow it; no timeout or retry changes.
- AC4: the artifact holds synthetic fixture data only.

## Test plan
| AC | Verification |
| --- | --- |
| AC1 | Manual: a throwaway branch with a deliberately failing WebKit test; download the artifact from its run |
| AC2 | `scripts/ci-checks.test.ts`: retention and per-attempt name |
| AC3 | Manual: compare the `e2e` job duration on the PR with recent green runs |
| AC4 | Manual: scan the downloaded artifact for emails, tokens and keys |

Classification: internal (CI).

## Trace: off (Mason, 2026-12-25)
The `e2e` job sets `trace: 'off'`. Measured in CI, even the smallest trace (no DOM snapshots or screencast) cost about 1.5 minutes on the `e2e` run step (five runs per arm: 632s without, 728s with) and a full trace more (908s, three runs). The slowest PR run took 16m10s of the 20-minute limit, and a job that times out uploads nothing. The screenshot and `error-context.md` show the screen at failure; for a trace, use the `e2e-repeat` workflow, which keeps full traces.

`web-shell` gets no upload step: its scripts use the Playwright library and write no `test-results/`.
