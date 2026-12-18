# Tasks

## 1. Test first

- [x] 1.1 `apps/web/test/today.test.tsx` › "spec: No entry yet": assert the first-line description (and the `journal/<date>.org` code) is absent, and the icon, heading, "Start a topic" and "Open yesterday" are present. Verify it fails on the current code.

## 2. Change

- [x] 2.1 `TodayScreen.tsx`: drop `detail` from the empty day's `EmptyState`, remove `FirstLineNote` and the unused `journalPath` import.
- [x] 2.2 `apps/web/e2e/list-rows.spec.ts` (C13): the empty day has no body paragraph and no code path; the icon, title and pill buttons keep their look and spacing.

## 3. Verification

- [x] 3.1 Run lint, typecheck, unit tests (and the C13 e2e); capture a 390px screenshot of the empty state.
