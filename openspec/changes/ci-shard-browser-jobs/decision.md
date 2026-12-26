# Decision (t_11f0c95b): proceed

Orca-free mode: author's plan, reviewed by the multi-review lenses on the PR. Internal (CI only): no QA pass.

## Acceptance criteria

- AC1: A check named `e2e` passes only when every `e2e` shard passed, and `web-shell` likewise.
- AC2: A pull request's CI run takes 6 minutes or less.
- AC3: The shards run the same tests as the unsharded suite (739 on the base commit), each once.
- AC4: Every screenshot script runs exactly once, with its no-flash and 44 by 44 px checks.

## Test plan

| Id | Verification |
|---|---|
| AC1 | `scripts/ci-checks.test.ts` gate tests, and a CI run on a scratch branch with one failing test in one shard |
| AC2 | `gh run view <id> --json jobs` on the PR run |
| AC3 | `playwright test --list` per lane compared with the unsharded list; shard totals in the PR run's logs |
| AC4 | `scripts/ci-checks.test.ts` "every screenshot script runs in exactly one web-shell group", and the PR run's logs |

## Choices

- Five lanes, not four plain shards. Playwright shards a file as one unit and cuts contiguous ranges by test count: `a11y.spec.ts` alone took 376 s, so no `--shard=i/n` alone could reach the target.
- `--fully-parallel` only on the a11y lanes: one worker, file order, and `a11y.spec.ts` already rebuilds its remote state when a worker starts mid-file. Other files keep their current execution.
- No shared build job: `vite build` takes seconds, less than passing an artifact between jobs.
- `screenshots:3` is the batch13 script alone (about a third of the time).
