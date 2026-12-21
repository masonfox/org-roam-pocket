# Tasks

Test names are fixed in `decision.md` (AC to test table). Each group lands its own tests and docs. Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run hygiene` before the first push of each group, and `vite build` plus `e2e/bundle-size.spec.ts` before the first push of group 4 (the entry chunk has a tight budget).

## 1. Task extraction in `packages/org`

- [x] 1.1 `packages/org/src/tasks.ts`: `parseOrgTimestamp(raw)` returning `{date, time?, repeater?, warning?, end?}` for `<…>` and `[…]` stamps, repeaters `+Nu`, `++Nu`, `.+Nu` (units h d w m y), warning `-Nu` / `--Nu`, ranges by their start. Verify: `packages/org/test/tasks.test.ts` › "task dates" (every form in the spec, plus malformed input returning null, never throwing).
- [x] 1.2 `extractTasks(text, file, note)` on `parseOrgDocument`: one entry per heading whose keyword is an open keyword (TODO PROJ LOOP STRT WAIT HOLD IDEA) or DONE/KILL; fields as in design.md D2; own and inherited tags (file tags and ancestors, `crypt` excluded); heading path; heading line as written; ordinal from the read view's heading numbering; planning line only when directly under the heading. Verify: `tasks.test.ts` › "extractTasks" (keyword sets, OKAY/YES/NO and checkbox keywords excluded, an indented or comma-escaped `* TODO` inside a source block excluded, a column-0 one kept as Org reads it, inheritance, planning after a blank line ignored) and › "ordinal equals the read view's" (every task's ordinal equals its heading's index in `headingSections`).
- [x] 1.3 `completeTask(text, section, now)` (refusing a repeating task: Emacs shifts its date instead) and `undoCompletion(text, section, {before, after})` (after `completionEdit`, which also returns the two section texts): the bytes of design.md D3 (CLOSED first, new unindented line before a drawer, existing order and spacing kept, stale stamp replaced, tags and priority untouched, CRLF and missing final newline, English day names). Verify: `tasks.test.ts` › "completeTask matches the Emacs table" (one case per row of D3) and › "undoCompletion restores the exact bytes" (a property test over the same cases: undo(complete(x)) equals x, including WAIT/IDEA/HOLD keywords and the planning-line-created case).
- [x] 1.4 Synthetic fixtures `fixtures/tasks/notes/*.org` holding every D3 case and the extraction edge cases (blocks, drawers, `COMMENT`, tags at every level, repeaters, ranges), with no real titles or UUID-shaped IDs. Verify: `npm run hygiene` passes; `tasks.test.ts` › "fixtures extract" reads them.
- [x] 1.5 Export from `packages/org/src/index.ts`. Verify: `npm run typecheck`.

## 2. Serve and cache the task list

- [x] 2.1 `ServedIndex.rebuild` runs `extractTasks` for each indexed note (file node present) in the same pass and commit, and exposes `tasks`. Verify: `apps/api/test/tasks-api.test.ts` › "tasks rebuilt with the index" (a pull that adds a TODO shows it; a save that completes one removes it from the open list) and › "a file with no file node lists no task".
- [x] 2.2 `GET /api/tasks` returning `{rev, builtAt, tasks}`, retrying a stale index first as `/api/index` does, read-only like every GET. Verify: `tasks-api.test.ts` › "GET /api/tasks" (shape, revision equals the index's, 503 stale behaviour mirrors `/api/index`).
- [x] 2.3 Client: `getTasks()` in `apps/web/src/api/client.ts`, a query in `queries.ts`, and an IndexedDB `kv/tasks` entry beside `kv/index` in `offline/cache.ts`, read when the network gives no answer and marked `fromCache`. Verify: `apps/web/src/api/queries.test.tsx` › "tasks query" and `offline/cache.test.ts` › "tasks come from the device when offline, with their age".
- [x] 2.4 Measure the rebuild with tasks over a synthetic 100-note corpus on the same runner as the existing index benchmark. Verify: a recorded number in the PR and `tasks-api.test.ts` › "rebuild with tasks stays under the index budget" (the bound the existing freshness test uses).

## 3. Navigation: Tasks replaces Recent

- [x] 3.1 `nav.ts`: `ROUTES` is Today, Find, New, Tasks, More; remove `recent`, `tabOnly` and the Sidebar filter; add the check-in-circle icon to `components/icons.tsx`; `router.tsx` `area('tasks')`; `#/recent` resolves to Find in the legacy URL table; delete `RecentScreen.tsx`. Verify: `AppShell.test.tsx` › "has a tab bar with Today, Find, New, Tasks and More", "the sidebar links Today, Find, New note, Tasks and More", "the sidebar still lists Recent notes and no Recent link", "the Tasks tab shows no badge"; `router.test.tsx` › "#/recent opens Find", "#/tasks is an area route".
- [x] 3.2 Tab fit. Verify: `e2e/tasks-tab.spec.ts` › "the 5 tabs fit at 320px / 375px / 390px" (replaces `e2e/recent-tab.spec.ts`, which is deleted along with its screen-list entry).
- [x] 3.3 Find's default list equals the sidebar's Recent list at every width. Verify: `FindScreen.test.tsx` › "default list is the sidebar's Recent list"; `e2e/tasks-tab.spec.ts` › "Find's Recent rows match the sidebar at 1280px".
- [x] 3.4 Spec deltas for `app-shell` and `search` stay true to the code. Verify: `openspec validate --all`.

## 4. The Tasks screen (data and layout)

- [x] 4.1 `apps/web/src/tasks/model.ts` (from the prototype's model, not its fixtures): `groupOf`, `dueOffset` (earlier date, deadline wins a tie), `relative`, `plan`, `isRepeating` (repeater on either date, or LOOP), the Agenda/Backlog split, note grouping and ordering, link wording with a zero part dropped. Verify: `tasks/model.test.ts` › "earlier of two dates", "deadline wins a tie", "warning period and time of day are ignored", "range counts by its start", "repeating by repeater or LOOP", "DST-crossing day offsets", "agenda groups and order", "backlog link wording", "notes by open count then title" (clock injected).
- [x] 4.2 `TasksScreen` (lazy chunk): eyebrow, `SegmentedControl` (Agenda default), chips (Tags sheet first, All, keywords present, Done), groups, `TaskRow`, `TaskCheckbox`, group headers pinned, "Show N more" at 5 rows (a group of 6 shows all), Backlog link, `NoteGroup`. Verify: `tasks/TasksScreen.test.tsx` › "Agenda groups", "Backlog collapsed notes and expansion", "row anatomy", "tags are not on rows", "tap row opens ?h=<ordinal>", "only the checkbox completes", "cap at 5, six shows all", "state resets on leaving", "done chip counts closed tasks", "agenda length does not grow with the backlog", "opens on Agenda with the eyebrow and no sentence", "switching view changes groups and chip counts", "zero tasks anywhere has no switch"; `apps/web/test/today.test.tsx` › "Today shows no task list".
- [x] 4.3 Date styling: overdue colour on overdue date and wording only; heavier weight today; `nowrap` phrase; no `--org-date`. Verify: `TasksScreen.test.tsx` › "date classes" and › "lingering row drops relative wording"; `e2e/tasks-tab.spec.ts` › "the date phrase never breaks at a dot" (390px, a phrase that cannot fit on line 2), › "due today is heavier and not overdue-coloured" and › "title wraps keep one left edge" (a wrapping title: the wrapped line's left edge equals the first title line's, and line 2 starts at the keyword's, each within 1px).
- [x] 4.4 Filters: keyword chips per view with view counts, tag sheet (`Sheet`, AND, inherited tags, removable chips first), no-match state. Verify: `TasksScreen.test.tsx` › "keyword chip counts follow the view", "inherited tags", "two tags AND", "no match".
- [x] 4.5 Done list (flat, newest first by CLOSED, 50, count of all closed). Verify: `TasksScreen.test.tsx` › "done list order and cap".
- [x] 4.6 Empty states: brand-new, nothing due (with "Open Backlog"), Backlog empty; first task makes the switch appear. Verify: `TasksScreen.test.tsx` › "empty states", "first task appears".
- [x] 4.7 Bundle. Verify: `e2e/bundle-size.spec.ts` passes without a new allowance; if it needs one, state the bytes in the PR.

## 5. Completion

- [x] 5.1 `useCompleteTask`: read the note at the current revision, `findSection` by `{ordinal, line}` (refuse on mismatch: "This task changed. Refresh and try again."), `completeTask`, `POST /api/notes/:id/save` with `baseRev` and device label, no draft, no editor. Verify: `tasks/completion.test.tsx` › "one save, only the heading changes", "refuses when the heading moved", "no draft is written", "IDEA and HOLD complete to DONE"; `apps/api/test/tasks-api.test.ts` › "a completion save commits #pocket: UPDATE <file> - <time>".
- [x] 5.2 Lingering row (4 s, struck through, DONE, no overdue wording), counts drop at once, toast "Marked DONE: <title>" with Undo, polite announcement. Verify: `completion.test.tsx` › "lingers 4 seconds then leaves", "counts drop at once", "toast names the task", "announced once".
- [x] 5.3 Undo as a second save, refused when the section changed. Verify: `completion.test.tsx` › "undo restores the task", "undo refused when the section changed"; `tasks.test.ts` (1.3).
- [x] 5.4 Unknown outcome (no response): re-read, show completed if the heading is already DONE with a stamp, else offer again. Verify: `completion.test.tsx` › "no response, completion had landed", "no response, it had not".
- [x] 5.5 Conflict in the row ("Not completed: this note changed on another device.", Review opens the conflict view, Try again re-reads and repeats), status Conflict. Verify: `completion.test.tsx` › "overlapping change shows the row state", "Review opens the conflict view", "Try again after resolve completes"; `apps/api/test/tasks-api.test.ts` › "overlapping completion returns 409 and records a conflict", "disjoint change elsewhere merges".

## 6. Disabled states and offline

- [x] 6.1 Repeating (repeater or LOOP): dimmed dashed checkbox, "repeats +1w" chip, inline reason on tap, no write. Verify: `completion.test.tsx` › "repeating task is disabled with a reason", "LOOP is repeating".
- [x] 6.2 Offline: no write, no queue entry, "Completing needs a connection.", list readable from the cache under the "From cache" line, enabled again on reconnect. Verify: `completion.test.tsx` › "offline tap writes and queues nothing"; `e2e/offline.spec.ts` › "Tasks reads from the cache offline" (extended).
- [x] 6.3 Read-only mode: no write, "Saving is paused, so tasks can't be completed.", the shell's banner visible, wording from the server's message where it has one. Verify: `completion.test.tsx` › "read-only mode".
- [x] 6.4 Accessibility: names, `aria-disabled`, targets, 320 layout, 200% text. Verify: `e2e/a11y.spec.ts` with the `tasks` screens added to `e2e/screens.ts` (empty, Agenda, Backlog, each disabled state); `e2e/tasks-tab.spec.ts` › "targets are 44px at 390px" and › "320px has no clipping or sideways scroll".

## 7. Conformance against Emacs

- [x] 7.1 Extend `conformance/sidecar/sidecar.el` with a task dump (org-element per headline: keyword, priority, title, tags with inheritance, SCHEDULED/DEADLINE/CLOSED with repeater and warning) and a completion mode applying `org-todo 'done` with `org-log-done` `'time` and a fixed clock, printing the buffer. Verify: the sidecar image builds in CI (`conformance` job).
- [x] 7.2 `conformance/src/tasks.ts` runner: extraction versus the dump over `fixtures/tasks/notes`; `completeTask` versus the oracle for every case; one normalisation (whitespace between a title and its tags). Verify: `conformance/src/tasks.test.ts` (compare logic, including a planted difference that fails) and the CI step "Compare tasks with the oracle" printing 0 mismatches.
- [x] 7.3 Record the oracle setting (manual). Verify: the corpus README names `org-log-done 'time`, and the result of Open Question 2 (Mason's live value) is in the PR.

## 8. End-to-end, screenshots, docs

- [x] 8.1 `e2e/tasks-tab.spec.ts` against the dev fixture server (invented garden notes with tasks): Agenda and Backlog flows, complete then Undo, the disabled states, the conflict row, pinned headers on scroll (390 and 1280), both themes. Verify: the spec passes in `e2e`, including › "headers stay pinned on scroll at 390 and 1280".
- [ ] 8.2 Screenshots: every state of the approved mockup (S01 to S14) at 390 and 1280, light and dark, plus Sepia and one generated theme at 390 for S01, and iPad 820 for S01, in `docs/screenshots/tasks-tab/`; the web-shell job passes. Verify: `npm run screenshots` in CI (web-shell); the manual check in `decision.md` AC8.
- [x] 8.3 `docs/tasks.md`: what the tab does, the completion bytes, the limits of v1, link from the README. Verify: README link check in `lint`; reviewed in the PR.
- [x] 8.4 Contrast for the new small-text pairs from `decisions-v3.md` (muted, overdue, keyword, `[#A]`, "Show N more", Undo; hover on sunken). Verify: `npm run contrast` passes and the pair table is in `docs/tasks.md`.

## Workflow follow-up

- Version bump belongs in the PR that lands the build; re-read main's version at handoff.
- After the build merges: `openspec archive add-tasks-tab` in its own change; delete the prototype worktree and branch `tmp-t_74177798-agenda-proto` (PC) and the PC scratch listed in `decisions-v3.md`.
- Candidate follow-ups (not in this change): repeating tasks (date shift and `LAST_REPEAT`), an offline completion queue, an Agenda glance on Today, the editor's TODO toggle stamping CLOSED, the Done list's own presentation.
