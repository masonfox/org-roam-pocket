# Decision

Reviewed proposal commit: `bee312cb` (base `2b395617`). Card t_8717d38c.

- Mason: chose to start implementing this plan; PR stays held for his review.
- dev: proceed. The plan's scope, non-goals and safety rules are consistent with the ask.
  Previews are kept in a separate memory with no `rev`, so they cannot become an edit base.
  One archived decision ("no cached note shown first") is superseded for display only.
- Delivery: apply in this same PR. No merge, ready, release, archive or deploy.
- Classification: user-facing.

## Acceptance criteria

- AC1: waits show nothing before 200 ms, a placeholder from 200 ms, a specific status from 2 s, one wait per screen, no minimum time.
- AC2: placeholders are static, themed, visible in forced colors, hidden from assistive technology; the status is announced once.
- AC3: feedback stays local (editor, pickers, move, queue, conflict, Show more), acts once, and failures are plain with Retry.
- AC4: the Tasks header is stable through code and data loading and failure; one `getTasks` per visit.
- AC5: sync details separate checking from a failed check; status vocabulary unchanged.
- AC6: returning within five minutes shows the same note or day at once, read-only, and always asks the server.
- AC7: a preview never becomes an edit base; drafts, conflicts, unsent saves and open subtopic text get no preview; the queue is unchanged.
- AC8: previews are bounded, memory only, and dropped by the app's own writes.
- AC9: each outcome of the check is handled (same, changed, offline copy, 404, failure with Retry, late answer).
- AC10: scroll position is restored on return; heading links and the user's own scrolling take precedence.
- AC11: Find restores query, mode, chip, pages, scroll and focus, then rechecks.

## Test plan

Exact test files and titles, as implemented and run for tasks.md 9.1-9.4.

| AC | Verification |
| --- | --- |
| AC1 | `src/loading/useWait.test.ts` (quiet at 199 ms, placeholder at 200 ms, status at 2,000 ms, no restart, ready content at 210 ms); `e2e/return-journeys.spec.ts` ("Today -> note -> back", "note -> Find -> back", "Tasks -> note -> back", WebKit + Chromium, fast/slow/failing) |
| AC2 | `src/loading/Placeholder.test.tsx` (`aria-hidden`, `aria-busy` region, status filled once at 2 s); `e2e/placeholder-theme.spec.ts` (no animation, differs from `--surface` in every theme, forced-colors border); `e2e/loading-states-a11y.spec.ts` (axe on placeholder/preview/checking/failed at 390/820/1280px, no sideways scroll at 200%) |
| AC3 | `src/loading/lazyWithRetry.test.tsx`; `src/editor/LinkPicker.test.tsx`, `src/shell/QuickSearch.indexWait.test.tsx`, `src/move/useMoveNote.wait.test.tsx`, `src/offline/QueueScreen.test.tsx`, `src/sync/ConflictScreen.wait.test.tsx`; `e2e/editor-load.spec.ts` (WebKit, 390px, slow/failed editor code) |
| AC4 | `src/tasks/TasksScreen.test.tsx`; `e2e/tasks-tab.spec.ts` ("Tasks first visit" fast/slow/failing, header never moves; "the date phrase never breaks at a dot" etc.); `e2e/return-journeys.spec.ts` ("Tasks -> note -> back") |
| AC5 | `src/sync/useSync.test.tsx`; `src/sync/sync-checking.test.tsx`; existing sync status tests pass unchanged |
| AC6 | `src/read/NoteScreen.sessionPreview.test.tsx`, `src/journal/TodayScreen.sessionPreview.test.tsx`, `src/api/queries.test.tsx` ("a note opened again shows a read-only preview at once, and sends a second GET"); `e2e/note-preview-return.spec.ts`; `e2e/return-journeys.spec.ts` |
| AC7 | `src/read/preview-rules.test.ts` ("no preview" lookup: draft, other view's draft, shell-held draft, conflict, save out, open subtopic text, just created, "Open as note"); `e2e/offline.spec.ts`, `e2e/open-as-note.spec.ts`, `e2e/note-field-reload.spec.ts` pass with unchanged expectations (verified by `git diff origin/main`, tasks.md 9.2) |
| AC8 | `src/api/preview-memory.test.ts` (5-minute limit, 20-entry/2,000,000-char limits, LRU, oversized note); `src/api/preview-eviction.test.ts` (write-start and write-settle eviction, the `NotesApi` write-method coverage test) |
| AC9 | `src/read/NoteScreen.sessionPreview.test.tsx` and `src/journal/TodayScreen.sessionPreview.test.tsx` (same, changed, `fromCache`, 404, 503/other failure with Retry, late answer); `e2e/note-preview-return.spec.ts`; `e2e/return-journeys.spec.ts` |
| AC10 | `src/router.test.tsx` ("narrowed to the router: it never scrolls (only a restored preview does, design 6)"); `src/read/scroll-restore.test.tsx`; `e2e/scroll-restore.spec.ts` (long note and long day, WebKit + Chromium, by Back and by opening again, identical and changed answers, within 2px) |
| AC11 | `src/search/FindScreen.test.tsx`, `src/search/useFullText.test.ts`; `e2e/find-restore.spec.ts` (WebKit + Chromium, two-page search, fast/slow/failing restored-results check) |
