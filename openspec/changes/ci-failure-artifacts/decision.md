# ci-failure-artifacts

Card: t_301c93ed. Disposition: proceed (scope set by the card).

## Acceptance criteria
- AC1: a failed `e2e` job offers a downloadable artifact holding the failed test's screenshot and trace, including for a WebKit page the spec opens itself.
- AC2: the artifact is kept 14 days, and a re-run does not collide with an earlier attempt's.
- AC3: tracing does not noticeably slow the `e2e` job; no timeout or retry changes.
- AC4: the artifact holds synthetic fixture data only.

## Test plan
| AC | Verification |
| --- | --- |
| AC1 | Manual: a throwaway branch with a deliberately failing WebKit test; download the artifact from its run |
| AC2 | `scripts/ci-checks.test.ts`: retention and per-attempt name |
| AC3 | Manual: compare the `e2e` run step duration on the PR with recent green runs |
| AC4 | Manual: scan the downloaded artifact for emails, tokens and keys |

Classification: internal (CI).

## Trace mode
Mean `e2e` run step in CI, three runs per mode: no trace 660s, full trace 908s, no screencast 834s, no screencast and no DOM snapshots 678s. The last is used: the other two are a large slowdown, close to the job's 20-minute limit.

A second comparison of the chosen mode, five runs per arm started together: no trace 632s (599 to 669), chosen mode 728s (613 to 913). So the minimal trace still costs roughly 1.5 minutes (about 15%). It is kept because the card asks for a trace in the artifact and the job stays inside its limit; `trace: 'off'` removes the cost and keeps the screenshot and `error-context.md`.

The trace holds actions, console and network; the screenshot and `error-context.md` show the screen at failure.

`web-shell` gets no upload step: its scripts use the Playwright library and write no `test-results/`.
