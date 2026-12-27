# Tasks

Start from fresh `origin/main`. Unit tests are Vitest; browser tests are Playwright on the built app. No new dependency.

## 1. Wait clock, placeholders and test gate

- [x] 1.1 Add `useWait(active, key)` (design 9); verify with fake timers: `quiet` at 199 ms, `placeholder` at 200 ms, `status` at 2,000 ms, no restart when the fallback changes under the same key, ready content shown at 210 ms
- [x] 1.2 Add the `Placeholder` variants and the always-mounted status region; verify with unit tests that blocks are `aria-hidden`, the region has `aria-busy`, and the status is filled once and only at 2 s
- [x] 1.3 Add `lazyWithRetry` with its local error boundary (design 10); verify a rejected import shows the message, Retry imports again, and nothing opens after unmount
- [x] 1.4 Add per-endpoint hold, delay and fail controls to the API proxy in `e2e/app-harness.ts` (WebKit bypasses `page.route` once the service worker is in control); verify with a small spec that a held `/api/notes/*` answer is delayed in WebKit and Chromium
- [x] 1.5 Add placeholders to the theme and forced-colors checks; verify that no animation is computed on them and that they differ from the surface in every theme

## 2. Tasks

- [x] 2.1 Add `TasksFrame` with the header and the one tasks query, and pass the result to the lazy screen (design 8); verify one `getTasks` call per visit and that the header node is the same before and after loading
- [x] 2.2 Show one wait, "Could not load tasks." and "Could not refresh tasks." with Retry; verify unit tests for slow code with slow data, failed code, failed first load and failed refresh with a list shown
- [ ] 2.3 Verify the view, filters and expanded groups still reset on each visit (existing Tasks tests pass unchanged)
- [ ] 2.4 Extend `e2e/tasks-tab.spec.ts` with fast, slow and failing first visits in WebKit and Chromium; verify the header's position never changes

## 3. Local feedback

- [ ] 3.1 Use the wait clock for cold Note and Today loads, with note and day placeholders under the real header; verify existing error, offline and restarting states are unchanged, and that focus on Back or the status survives each swap
- [ ] 3.2 Keep Read text, and a section's own text, mounted until the editor's code is ready, with "Opening editor…" by the control; verify slow and failed code, a second tap, leaving meanwhile, and that a stored draft survives a failed import
- [ ] 3.3 Add local waits to the link picker, MOC picker and quick search; verify the sheet's field stays usable while its list loads, and that focus returns to the opener when opening fails
- [ ] 3.4 Update the move sheet's code, folder list and send states; verify "Moving…" shows at once and a second tap sends nothing
- [ ] 3.5 Update the queue screen's read and per-entry sending states; verify entries, order and delete rules are unchanged
- [ ] 3.6 Update the conflict view and merge editor; verify `useConflict` keeps `gcTime: 0`, no action is offered before both versions are loaded, and both versions stay while the merge editor loads
- [ ] 3.7 Apply the timing rule to Find's searching state and "Show more"; verify loaded rows stay on a slow and on a failed page
- [ ] 3.8 Add a WebKit e2e at 390px for a slow and a failed editor load, from Edit and from a heading's pencil; verify the text stays visible and does not jump

## 4. Sync details

- [ ] 4.1 Expose `checking`, `failed` and `known` from `useSync` without touching `deriveStatus`; verify the existing status tests pass unchanged
- [ ] 4.2 Show "Checking sync status…" and "Could not check sync status." with Retry in Settings and the Not synced detail; verify fast, slow and failed checks, and that a failed check keeps known details
- [ ] 4.3 Verify by test that the periodic pull adds no line, toast or announcement, and that Conflict, Not synced and N queued stay and open their views during a failed check

## 5. Preview memory

- [ ] 5.1 Add `PreviewMemory` (design 1 and 2); verify the five-minute limit from leaving (4:59, 5:01, clock moved back), the 20-entry and 2,000,000-character limits, least-recently-used order, and one oversized note
- [ ] 5.2 Record only server GET answers; verify that `fromCache` copies and optimistic `setQueryData` text are never recorded, and that nothing is written to localStorage, sessionStorage or IndexedDB
- [ ] 5.3 Add `withPreviewEviction` in `createApp`, dropping entries both when a write starts and when it settles; verify a read that starts before, during or after a write, a save under another view of the same file, a task completion and a queue replay
- [ ] 5.4 Add a test that lists the write methods of `NotesApi` and fails when one is not classified for eviction

## 6. Previews on Note and Today

- [ ] 6.1 Add the preview type without `rev` and the lookup rules for "no preview" (design 4); verify by test each of: draft, other view's draft, shell-held draft, conflict, save out, open subtopic text, just created, "Open as note"
- [ ] 6.2 Render previews in `NoteScreen` with `verified` and `preview` kept apart; verify the first frame shows the text, the GET is always sent, `onLoaded` waits for the answer, and an identical answer remounts nothing
- [ ] 6.3 Render previews in `TodayScreen` by date and node ID; verify midnight, day stepping with a slow answer, a day whose note changed or is gone, no index yet, live queued cards, and Quick Add during the check
- [ ] 6.4 Hold every note-writing control during the check, including Alt+arrows and create from a missing link; verify early use writes nothing, says "Checking for changes…", and that the next save uses the new `baseRev`
- [ ] 6.5 Handle each outcome of design 5; verify changed text, `fromCache`, 404, 503, a network failure with Retry, and a late answer after moving to another note
- [ ] 6.6 Update the `queries.test.tsx` case "no cached copy shown first" to expect a read-only preview and a second GET; verify the other save and reload race tests there pass unchanged
- [ ] 6.7 Record in the comment on `noteQuery` that `gcTime: 0` stays and that this change supersedes the archived decision for previews only; verify the comment names the design file

## 7. Scroll on return

- [ ] 7.1 Track, freeze and restore the reading position (design 6); verify that heading links and focus from Find take precedence, and that the user's own scroll is never undone
- [ ] 7.2 Narrow the `never scrolls the window` router test to the router; verify it still fails if the router's scroll listener comes back
- [ ] 7.3 Add an e2e in WebKit (iPhone) and Chromium for a long note and a long day, by Back and by opening again, with an identical and a changed answer; verify the first visible heading stays within 2 px

## 8. Find

- [ ] 8.1 Keep the results snapshot in the shell and start `useFullText` from it (design 7); verify the exact query with its spaces, mode, chip, pages and rows, with no "Searching…" and no debounce
- [ ] 8.2 Check restored results; verify the same `rev`, a changed `rev` with two pages swapped together, `rev` changing twice, a failed check with Retry, a query edited meanwhile, and an address query
- [ ] 8.3 Restore scroll, and focus the opened result without scrolling to the field; verify a fresh visit still focuses the field
- [ ] 8.4 Add an e2e in WebKit and Chromium that opens a result from the second page and goes back, with fast, slow and failing search

## 9. Integration

- [ ] 9.1 Run the return journeys (Today to note and back, note to Find and back, Tasks to note and back) in WebKit and Chromium with fast (under 200 ms), slow (3 s) and failing answers; verify no loading indication on fast ones, one status on slow ones, and Retry on failing ones
- [ ] 9.2 Run the offline, section edit, open as note and note field reload specs; verify they pass without changed expectations
- [ ] 9.3 Run the axe checks on placeholder, preview, checking and failed states at 390, 820 and 1280px; verify no violations and no sideways scroll at 200% text
- [ ] 9.4 Run lint, typecheck, unit tests, contrast, hygiene and the bundle budget; verify all pass and `package-lock.json` is unchanged

## Workflow follow-up

- Check returns and scroll on a real iPhone, as an installed app, before release.
- Archive the change after review.
