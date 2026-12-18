# Decision: remove-empty-journal-description

Classification: `user-facing`

Disposition: proceed.

## Decision

Remove the empty day's description paragraph ("The first line creates `journal/<date>.org` with the ID <date> and the title “…”.") from Today. Keep the 30px icon, the heading and the two actions. The paragraph comes from `EmptyState`'s optional `detail`; omitting it leaves the stack as icon → heading → actions with the same `gap-(--space-3)` and the actions' `mt-(--space-1)`, so no spacing rule assumed it. `FirstLineNote` and the `journalPath` import become unused and are removed; `EmptyState.detail` stays (it is the shared component's API).

## Acceptance criteria

- AC1: The empty day (today and another day) does not show the first-line description: no text naming `journal/<date>.org`, the day's ID or its title, and no `<code>` path inside the empty state.
- AC2: The empty day still shows the note icon, the heading ("Nothing written today yet" / "Nothing written on this day yet"), and the buttons "Start a topic" (primary, focuses the new-topic field) and "Open yesterday" (steps back a day).
- AC3: No layout regression: the empty state stays left aligned with no card, 30px icon, Literata 23/600 title, 44–48px pill buttons starting at the left edge, and no horizontal overflow at 390px.

## Test plan

| AC | Test |
| --- | --- |
| AC1 | **Regression (fails before, passes after):** `apps/web/test/today.test.tsx` › "spec: Empty day" › "spec: No entry yet (the empty state, and no file until text is added)" (asserts the description and the code path are absent). |
| AC2 | Same unit test (icon, heading, both buttons and what they do); `today.test.tsx` › "a date without a file shows the empty state" (another day's heading). |
| AC3 | `apps/web/e2e/list-rows.spec.ts` › "C13: the empty day is left aligned with no card: 30px icon, Literata 23/600 title, no description, pill buttons" (asserts the title is followed directly by the actions); manual: screenshots at 390px `docs/screenshots/batch9/9-empty-today-phone-390-*.png`. |

## Assumptions (decided, not asked)

- The delta is a MODIFIED "Empty day" requirement as briefed; its base lives in the unarchived `org-roam-pocket-mvp` change, so `openspec validate` passes but archiving will need that change's spec archived first (same situation as `fix-date-picker-26`).
- `docs/review-batches-4-6.md` is a historical review log and is left as is.

## Implementation evidence (2026-12-18)

- Regression test failed before the fix (`today.test.tsx`: "expected 'Nothing written today yetThe first li…' not to match …" for today and the other day) and passes after.
- `npm run lint`, `npm run typecheck`: pass. `vitest run`: 104 files, 3740 passed, 2 skipped. Playwright `e2e/list-rows.spec.ts` + `e2e/a11y.spec.ts`: 144 passed (C13 included).
- Screenshots: `docs/screenshots/batch9/9-empty-today-*.png` regenerated with `screenshots-today.ts` (other batch9 captures left as they were; only pixel noise changed there).
- Multi-review: round 1 (correctness, tests, maintainability, spec/conventions, a11y/UX; security skipped as the diff only removes static text; reviewers ran as Claude because Codex hit its usage limit): correctness and a11y/UX PASS, 4 low findings (stale test title in this file, task 3.1 unticked with a machine-local evidence path, another-day test missing title/paragraph checks, C13 missing the overflow check), all confirmed and fixed. Round 2 (correctness on the fixes): PASS.
