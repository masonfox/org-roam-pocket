# bundle-allowance-files (t_94ba02e2)

`e2e/bundle-size.spec.ts` changed in 11 of the last 40 main commits and collided across
cards. Base: `91807f1` (main, 0.12.6). Test-only, no spec delta, no version bump (the card
says so; a push that leaves the version unchanged releases nothing).

## Decision

- One `e2e/bundle-allowances/<feature>.json` per allowance, with its bytes and reasoning.
  The directory is read as is: no index and no pinned total, which would be a shared line.
- The baseline and the 2,000 B limit stay in code (`e2e/bundle-budget.ts`). The allowances
  still total 18,400 B, so the check passes and fails at the same byte as before.
- A stray or malformed file fails the check instead of being skipped or counted as zero.

## Acceptance criteria

- AC1: The limit and its strictness are unchanged.
- AC2: Two features' allowances share no line.
- AC3: The limit still fails when exceeded.

## Test plan

| Id  | Verification                                                                        |
| --- | ----------------------------------------------------------------------------------- |
| AC1 | `apps/web/test/bundle-budget.test.ts`, "passes at the limit…"; e2e `bundle-size`    |
| AC2 | `apps/web/test/bundle-budget.test.ts`, "counts a new feature file"; one file each   |
| AC3 | Same boundary test; manual: run `bundle-size` with an allowance removed, expect red |
