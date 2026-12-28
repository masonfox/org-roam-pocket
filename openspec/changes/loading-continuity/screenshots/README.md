# Screenshots (t_8717d38c)

Real WebKit captures (iPhone viewport, 390x844) from the loading-continuity
e2e suite, using only invented fixtures. Each shows one state from
tasks.md 9.1's three return journeys (Today, Note, Tasks) plus Find's own
restored-results check.

Captured by temporarily adding `page.screenshot()` calls to already-passing
specs at the exact moments they assert on (`e2e/return-journeys.spec.ts`,
`e2e/loading-states-a11y.spec.ts`, `e2e/tasks-tab.spec.ts`,
`e2e/find-restore.spec.ts`), running them, then reverting those specs —
nothing here depends on a one-off script.

## Note

- `note-fast.png` — back on a note at once, no loading indication (fast return).
- `note-slow-placeholder.png` — a cold note load's placeholder (390px).
- `note-return-before-leaving.png` — the note, right before leaving for Find.
- `note-return-on-return-checking.png` — "Checking for changes…" on a slow return.
- `note-error-retry.png` — "Could not check for changes." with Retry.

## Today

- `today-fast.png` — back on Today at once, no loading indication (fast return).
- `today-return-before-leaving.png` — Today's day, right before leaving for a note.
- `today-return-on-return-checking.png` — "Checking for changes…" on a slow return.
- `today-error-retry.png` — "Could not check for changes." with Retry.

## Tasks

- `tasks-fast.png` — the list back at once, no loading text (fast return).
- `tasks-slow-placeholder.png` — a cold Tasks load's placeholder and status.
- `tasks-return-before-leaving.png` — Tasks, right before leaving for a note.
- `tasks-return-on-return.png` — a slow return: the old list stays, no loading text (by design).
- `tasks-error-retry.png` — "Could not refresh tasks." with Retry, list stays.

## Find

- `find-fast.png` — both result pages back at once, no "Searching…" (fast return).
- `find-return-before-leaving.png` — Find's two-page search, right before opening a result.
- `find-return-on-return.png` — a slow return: both pages stay, no "Searching…" (by design).
- `find-error-retry.png` — "Could not refresh results." with Retry, both pages stay.

## A fix made along the way

`note-error-retry.png` first showed the Retry button's label breaking
mid-word ("Ret" / "ry") on the crowded Note header row (Read/Edit toggle +
status + Retry, all on one line at 390px, with the app's global
`overflow-wrap: anywhere`). Fixed in `NoteScreen.tsx` by letting that row
wrap (`flex-wrap`) instead of letting the button's own text wrap; the
"More actions" (···) button can now drop to its own line when the row is
full, which is the header's existing wrap mechanism elsewhere. A regression
test for this (`e2e/loading-states-a11y.spec.ts`, "failed" at 390px: the
Retry button's text renders on one line) is now permanent.
