# Decision (t_5d60a71b): proceed

Orca-free mode: author's plan, reviewed by the multi-review lenses on the PR.

## Acceptance criteria

- AC1: A manual workflow repeats one spec with the CI image and build, `--repeat-each`, `--retries 0`.
- AC2: The job summary shows "N failed / M runs"; report and failure traces are a downloadable artifact.
- AC3: A bad `repeat` or a `spec` outside `apps/web/e2e` is refused before anything runs.
- AC4: Read-only; nothing can publish or write to the repository.

## Test plan

| Id | Verification |
|---|---|
| AC1 | A dispatched run from the PR branch (date-picker, Pixel 7 Chromium, 50) |
| AC2 | The same run's summary and `gh run download` |
| AC3 | `scripts/e2e-repeat.test.ts`, and a dispatched run with a bad input |
| AC4 | `scripts/e2e-repeat.test.ts` "the workflow is manual, read-only" |

## Choices

- The Playwright config declares no projects, so `project` is matched against the test title (device describe blocks).
- The image is read from the tested ref's `ci.yml`, so there is no third pin to bump.
- No npm cache, and refs must be on a branch or tag here: a run of another ref cannot feed CI's caches, and a fork's commit is not run.
