# Decision (t_c5556f41): proceed

Orca-free mode: author's plan, reviewed by the multi-review lenses on the PR. Test-only.

## Root cause

Opening Settings sends `GET /api/sync` (details) and `POST /api/sync { push: false }` (the pull on open).
The POST answers with the details nested under `details`. The test's mock added its 2030 times at the
top level of both answers, so the POST kept the real times, and `useSync` writes `res.details` into the
same cache as the GET. When the pull answered after the GET, the real time replaced 2030. The test passed
only if it read the line between the two. e2e-repeat run 51868411725 on main: 5 of 200 failed.

The app is right: the pull is the newer answer.

## Acceptance criteria

- AC1: The mock puts its times where each request's answer carries them.
- AC2: The test always runs the order that failed (the pull answered last), and measures after both.
- AC3: The "rows do not move" assertion is unchanged.

## Test plan

| Id | Verification |
|---|---|
| AC1 | Original test with the pull delayed: fails on both engines showing the real time; fixed test with the same delay: passes |
| AC2 | `settings-reorg.spec.ts` "the rows stay put while the sync details load": the pull waits for the details and alone carries 2030 |
| AC3 | Diff review; e2e-repeat x100 on the branch |
