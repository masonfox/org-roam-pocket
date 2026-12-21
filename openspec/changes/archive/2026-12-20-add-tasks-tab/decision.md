# Decision: add-tasks-tab

Classification: `user-facing`

## Context

Card "org-roam-pocket: OpenSpec proposal for the Tasks tab (Agenda | Backlog), spec only (t_0ffc657b)", following the approved design gate "org-roam-pocket: design concept for a Tasks / Agenda tab (mockup only, design gate) (t_74177798)". Mason approved variant A, mockup v3, with Q1 to Q19 resolved as recommended and two build-time fixes (the date phrase never breaks at a "·"; "Due today" is heavier, not overdue-coloured). This change is **spec only**: no application code is written here, and apply waits for Mason's review.

Base: `origin/main` at `689881b2d70e64461c2bd096d34d3b51f0f6ddaa` (version 0.3.13) when the branch was cut. Main later advanced to `946359d` (the Today redesign, PR #81: no version bump, no OpenSpec file); this branch merges with it cleanly (`git merge-tree`, GitHub `CLEAN`). The PR carries one patch bump above main's version read at handoff (see "This PR" below).

## Decision

Disposition: `escalate`. The plan is complete and reviewed, and every routine choice is made and recorded in `design.md`; seven points need Mason before apply (design.md, Open Questions), each with a recommendation. If Mason accepts the recommendations as written, apply proceeds with no spec change. Apply is not started by this card.

Choices made here that the approved design did not settle (each reversible, each in `design.md`):

- The task extraction is part of this change and is built on the read view's parser, so the ordinal behind `?h=` is right by construction (D1).
- The list is served by a new `GET /api/tasks` beside the unchanged `GET /api/index`, and cached on the device with the index (D2).
- Completion is spliced on the client and sent through the existing note save; no new write route (D4). Undo is a second commit (D5).
- The bytes of a completion were taken from a run of the pinned oracle, not assumed (D3); the one difference that stays is Emacs's re-alignment of tags.
- Tags are off the rows entirely, as `decisions-v3.md` has it; the card's summary reads differently (Open Question 1).
- `#/recent` opens Find; the dead `tabOnly` flag and `RecentScreen` are removed (D9).
- View, filters, expanded notes and "Show N more" reset when leaving Tasks (D7).
- Tasks load as a lazy chunk so the entry chunk's budget is not spent (D8).

## Acceptance criteria

- AC1: Navigation. A phone shows five tabs, Today, Find, New, Tasks, More, each at least 44px by 44px, equal width, nothing clipped at 320px, 375px and 390px; there is no Recent tab; `#/recent` opens Find; the sidebar (1024px and above) lists Today, Find, New note, Tasks and More plus its Recent list, with no Recent link; Find's default list is the sidebar's Recent list.
- AC2: What counts. The seven open keywords are listed, DONE and KILL are hidden and counted by the Done chip, journal-note tasks are listed with the journal label, OKAY, YES, NO and checkbox keywords and indented or comma-escaped `* TODO` lines inside blocks are not tasks (a star at column 0 is a heading to Org, so it is one here), and tasks in a file with no file node are not listed.
- AC3: Dates. A task with both dates is grouped by the earlier (a deadline wins a tie); time of day and warning periods do not move it; ranges count by their start; a repeater or LOOP makes it repeating; "today" is the device's local date.
- AC4: Agenda. Overdue, Today and Next 7 days, all expanded, ordered by date, empty groups omitted; the foot link reads "Backlog · N later · M undated" with a zero part dropped; the Agenda does not grow with the backlog.
- AC5: Backlog. Later, then undated tasks by source note, collapsed, most open tasks first then title; expanding lists the tasks with the heading path on line 2; nothing is remembered after leaving Tasks.
- AC6: Rows. Two lines as specified (checkbox, keyword, title / priority, note, date phrase), tags never shown, the row opens the note at the ordinal, only the checkbox completes.
- AC7: Date styling. Overdue date and wording in the overdue colour, others muted, no `--org-date`, today's phrase heavier and not overdue-coloured, the phrase never breaks at a "·", a lingering row drops the relative wording.
- AC8: Long groups. Cap of 5 with "Show N more" and "Show fewer", a group of 6 shows all, headers pinned, opaque and released at the group's end (including below the desktop header at 1280px); on a real iPhone, pinned headers clear the safe-area inset (manual).
- AC9: Filters. Tags chip first (sheet, AND, inherited tags, removable chips), keyword chips only for keywords in the view with that view's counts, Done last, no-match state.
- AC10: Done list. Flat, newest first by CLOSED stamp, 50 at most, count of all closed tasks.
- AC11: Empty states. Brand-new (no switch, no chips, the TODO hint), "Nothing due" with "Open Backlog", "Backlog is empty", and the switch appears with the first task.
- AC12: Completion flow. A checkbox tap writes one note save (one commit `#pocket: UPDATE <file> - <time>`), refuses when the heading moved, opens no draft or editor, the row lingers 4 seconds struck through then leaves, counts drop at once, every open keyword completes to DONE.
- AC13: Completion bytes. For every case of design.md D3 the app's output equals the pinned Emacs oracle's (apart from tag padding), and the unit table equals the D3 table.
- AC14: Undo. The toast reads "Marked DONE: <title>" with Undo; Undo writes the inverse as a second save, restores the exact prior bytes (prior keyword, stamp and any planning line the completion created removed), and is refused when the section changed.
- AC15: Disabled states. Repeating (including LOOP), offline and read-only checkboxes are dimmed, `aria-disabled`, write nothing, queue nothing, and say why; the repeating box is dashed with its chip.
- AC16: Conflict. An overlapping change leaves the task open, shows "Not completed: this note changed on another device." with Review and Try again, status Conflict; a disjoint change merges silently.
- AC17: Offline reading. Tasks list from the device's cache under the "From cache" line, rows open cached notes, never-cached shows "not available offline".
- AC18: Extraction. Each heading yields keyword, priority, title, own and inherited tags (`crypt` excluded), dates with repeater and warning, note, heading path, ordinal equal to the read view's, heading line as written; the list is rebuilt with the index after pulls and writes and the full rebuild of about 100 notes stays under one second.
- AC19: Accessibility and layout. Targets 44px at 390px, no clipping or sideways scroll at 320px, 390px, 820px and 1280px, accessible names, polite announcement, AA contrast of the new small-text pairs in light and dark.
- AC20: CI. `lint`, `typecheck`, `unit`, `conformance` (including the task comparison), `contrast`, `hygiene`, `docker-build`, `e2e` and `web-shell` pass on the head; `openspec validate --all` passes.

## Test plan

Test files are named by basename here; their paths are in `tasks.md`. Titles in quotes are the exact `it`/`test` titles.

| AC | Verification |
| --- | --- |
| AC1 | Unit `AppShell.test.tsx` › "has a tab bar with Today, Find, New, Tasks and More", "the sidebar links Today, Find, New note, Tasks and More", "the sidebar still lists Recent notes and no Recent link", "the Tasks tab shows no badge"; `router.test.tsx` › "#/recent opens Find", "#/tasks is an area route"; `FindScreen.test.tsx` › "default list is the sidebar's Recent list"; e2e `tasks-tab.spec.ts` › "the 5 tabs fit at 320px / 375px / 390px", "Find's Recent rows match the sidebar at 1280px" |
| AC2 | `packages/org/test/tasks.test.ts` › "extractTasks" (keyword sets, other keywords, block lines); `TasksScreen.test.tsx` › "Agenda groups", "done chip counts closed tasks"; `tasks-api.test.ts` › "a file with no file node lists no task" |
| AC3 | `tasks/model.test.ts` › "earlier of two dates", "deadline wins a tie", "warning period and time of day are ignored", "range counts by its start", "repeating by repeater or LOOP", "DST-crossing day offsets"; `tasks.test.ts` › "task dates" |
| AC4 | `tasks/model.test.ts` › "agenda groups and order", "backlog link wording"; `TasksScreen.test.tsx` › "opens on Agenda with the eyebrow and no sentence", "switching view changes groups and chip counts", "Agenda groups", "agenda length does not grow with the backlog"; `apps/web/test/today.test.tsx` › "Today shows no task list" |
| AC5 | `tasks/model.test.ts` › "notes by open count then title"; `TasksScreen.test.tsx` › "Backlog collapsed notes and expansion", "state resets on leaving" |
| AC6 | `TasksScreen.test.tsx` › "row anatomy", "tags are not on rows", "tap row opens ?h=<ordinal>", "only the checkbox completes"; e2e `tasks-tab.spec.ts` › "title wraps keep one left edge" |
| AC7 | `TasksScreen.test.tsx` › "date classes", "lingering row drops relative wording"; e2e `tasks-tab.spec.ts` › "the date phrase never breaks at a dot", "due today is heavier and not overdue-coloured" |
| AC8 | `TasksScreen.test.tsx` › "cap at 5, six shows all"; e2e `tasks-tab.spec.ts` › "headers stay pinned on scroll at 390 and 1280" (screenshot compare); manual, Mason on an iPhone: open Tasks with a long Agenda, scroll, expect each header to stay below the status bar and not under the notch, report a screenshot if not |
| AC9 | `TasksScreen.test.tsx` › "keyword chip counts follow the view", "inherited tags", "two tags AND", "no match" |
| AC10 | `TasksScreen.test.tsx` › "done list order and cap" |
| AC11 | `TasksScreen.test.tsx` › "empty states", "first task appears", "zero tasks anywhere has no switch" |
| AC12 | `tasks/completion.test.tsx` › "one save, only the heading changes", "refuses when the heading moved", "no draft is written", "IDEA and HOLD complete to DONE", "lingers 4 seconds then leaves", "counts drop at once"; `apps/api/test/tasks-api.test.ts` › "a completion save commits #pocket: UPDATE <file> - <time>" |
| AC13 | `packages/org/test/tasks.test.ts` › "completeTask matches the Emacs table"; `conformance/src/tasks.test.ts` and the CI step "Compare tasks with the oracle" (0 mismatches) |
| AC14 | `completion.test.tsx` › "toast names the task", "undo restores the task", "undo refused when the section changed"; `tasks.test.ts` › "undoCompletion restores the exact bytes" |
| AC15 | `completion.test.tsx` › "repeating task is disabled with a reason", "LOOP is repeating", "offline tap writes and queues nothing", "read-only mode"; e2e `a11y.spec.ts` (tasks screens) |
| AC16 | `completion.test.tsx` › "overlapping change shows the row state", "Review opens the conflict view", "Try again after resolve completes"; `tasks-api.test.ts` › "overlapping completion returns 409 and records a conflict", "disjoint change elsewhere merges" |
| AC17 | `offline/cache.test.ts` › "tasks come from the device when offline, with their age"; e2e `offline.spec.ts` › "Tasks reads from the cache offline" |
| AC18 | `tasks.test.ts` › "extractTasks", "ordinal equals the read view's"; `tasks-api.test.ts` › "tasks rebuilt with the index", "GET /api/tasks", "rebuild with tasks stays under the index budget"; conformance extraction comparison |
| AC19 | e2e `a11y.spec.ts` (tasks screens, both themes), `tasks-tab.spec.ts` › "targets are 44px at 390px", "320px has no clipping or sideways scroll"; `npm run contrast` and the pair table in `docs/tasks.md` |
| AC20 | `gh pr checks` on the apply PR; `openspec validate --all` |

Bug-fix regression rule: n/a (a feature). Removal check: the Recent-tab tests (`e2e/recent-tab.spec.ts`, the Recent-screen unit tests) are deleted with the screen and replaced by AC1's; a test of the old behaviour must fail against the new code.

## Traceability: every design decision to its requirement

IDs are the headings of the decision notes (`decisions-v1.md` to `decisions-v3.md`, "V1.n" the n-th departure of v1, "V2.n"/"V3.n" likewise, "Qn" the numbered questions) and the approval comment (A) and card (C). "tasks" is `specs/tasks/spec.md`.

| ID | Decision | Where it lives |
| --- | --- | --- |
| V1.1 | Only the checkbox completes | tasks, "Two-line task rows" › "Only the checkbox completes" |
| V1.2 | Completed row lingers 4 s, counts drop at once | tasks, "Complete a task" › "Tap the checkbox" |
| V1.3, Q16 | Done chip, 50 most recent; its presentation left to build | tasks, "Done list"; design D11 |
| V1.4 | Tags chip first, sheet, AND, removable chips | tasks, "Filters" › "Two tags combine with AND" |
| V1.5, V2.1 | Header sentence dropped | tasks, "Tasks area and view switch" › "Open Tasks" |
| V1.6, V3 | Breadcrumb dropped from rows; the heading path shows only inside an expanded note, in full (v1's "…" shortening is dropped) | tasks, "Backlog view" › "Expand a note" |
| V1.7 | LOOP is repeating | tasks, "Task dates…" › "Repeaters and LOOP"; "Completion is disabled…" › "LOOP" |
| V1.8 | JOURNAL label on journal tasks | tasks, "What counts as a task" › "Journal notes count" |
| V1.9, V2.2 | Keyword is the app's `TodoKeyword`, one open colour | tasks, "Two-line task rows" |
| V1.10, V2.4 | Relative wording merged in; not on a completed row | tasks, "Date colours and weight" › "Completed row" |
| V1.11, V2.5 | Disabled is dimmed not hidden; dashed box and "repeats" chip; tap explains | tasks, "Completion is disabled, not hidden…" |
| V1.12 | Conflict stays in the row: Review / Try again | tasks, "A conflict stays in the row" |
| V1.13 | One new tab icon | app-shell, "Phone navigation" |
| U1, U2 | Every note is a source; open and closed keyword sets | tasks, "What counts as a task" |
| U3, V3.1 to V3.3 | Five groups become Agenda and Backlog | tasks, "Agenda view", "Backlog view" |
| U4, Q14 | SCHEDULED vs DEADLINE distinct, as "Sched" and "Due" words (v1's glyph and weight cues go with the old labels) | tasks, "Two-line task rows" (date phrase); design D11 |
| U5, V3.6 | Priority cookie at the start of line 2 | tasks, "Two-line task rows" › "Row anatomy" |
| U6 | Row opens the note at the heading | tasks, "Two-line task rows" › "Open at the heading" |
| U7 | Atomic edit: keyword plus CLOSED, as Emacs | tasks, "Complete a task", "Completion writes what Emacs writes" |
| U8, Q13 | Undo toast names the task | tasks, "Undo names the task" |
| U9 | Repeating tasks disabled in v1 | tasks, "Completion is disabled…", "Limits of the first version" |
| Q1 | Keep Recent's (fourth) slot | app-shell, "Phone navigation" › "Tasks takes the fourth slot" |
| Q2 | No overdue badge | tasks, "Limits…" › "No badge" |
| Q3 | LOOP repeating; IDEA and HOLD complete to DONE | tasks, "Complete a task" › "IDEA completes to DONE" |
| Q4 | Repeating tasks later | tasks, "Limits…"; tasks.md follow-ups |
| Q5 | Keyword and CLOSED only | tasks, "Completion writes what Emacs writes"; design D3, Open Question 2 |
| Q6 | Inherited tags in the filter | tasks, "Filters" › "Inherited tag"; note-index, "Task extraction" |
| Q7 | Warning periods ignored | tasks, "Task dates…" › "Warning period and time of day are ignored" |
| Q8 | No offline queue | offline-queue, "Completing a task needs a connection" |
| Q9, Q18 | Expanded and "Show more" state resets on leaving | tasks, "Tasks area and view switch", "Backlog view", "Long groups" |
| Q10 | Today glance is a later add-on | tasks, "Limits…" › "No Today block"; tasks.md follow-ups |
| V2.3, Q11 | Hairline between rows | tasks, "Two-line task rows" |
| V2.6 | Offline uses the "From cache" line pattern; dot stays Saved | offline-queue, "Tasks are readable offline"; tasks, "Completion is disabled…" |
| V2.7, V3.11 | "Nothing due" empty state | tasks, "Empty states" › "Nothing due" |
| V2.8 | Tag sheet is the real `Sheet` | tasks, "Filters" |
| Q12 | Ink-filled selected chip left as is | design D11 (out of scope line) |
| V3.4 | Two-line rows | tasks, "Two-line task rows" |
| V3.5 | Tags off the rows | tasks, "Two-line task rows" › "Tags are not on rows"; Open Question 1 |
| V3.7 | Overdue colour only for overdue; muted otherwise; no olive | tasks, "Date colours and weight" |
| V3.8 | Cap 5, one-over shows all, pinned headers | tasks, "Long groups" |
| V3.9 | Chips apply within the view; keyword chips only when present | tasks, "Filters" |
| V3.10 | Brand-new user empty state | tasks, "Empty states" › "Brand-new user" |
| V3.12 | S06 to S10 states on two-line rows | tasks, "Completion is disabled…", "Undo names the task", "A conflict stays in the row" |
| Q15 | Backlog link wording, zero part dropped | tasks, "Agenda view" › "Link to Backlog", "Link wording drops a zero part" |
| Q17 | Notes ordered by open-task count then title | tasks, "Backlog view" › "Notes with most tasks first" |
| Q19 | Both dates: show the earlier | tasks, "Task dates…" › "Earlier of two dates" |
| A1 | Variant A (Tasks replaces the phone Recent tab) | app-shell, "Phone navigation" |
| A2 | Q1 to Q19 as recommended | the rows above |
| A3 | Date phrase never breaks at a "·" | tasks, "Date colours and weight" › "No dangling separator" |
| A4 | "Due today" heavier, not the overdue colour | tasks, "Date colours and weight" › "Due today is heavier" |
| A5 | Keyword red vs overdue red unchanged | design D11 (out of scope line) |
| A6 | Prototype kept for reference | design Context; tasks.md follow-ups |
| C1 | Recent notes become Find's default on phones | search, "Recent notes by default"; app-shell, "Phone navigation" |
| C2 | Sidebar keeps Recent and gains Tasks | app-shell, "Wide navigation" |
| C3 | Design for a list that grows from nothing | tasks, "Empty states" (last sentence, "First task appears") |
| C4 | Open item 1, indexer | design D1; note-index, "Task extraction"; tasks.md group 1 and 2 |
| C5 | Open item 2, exact bytes and Emacs agreement | design D3; tasks, "Completion writes what Emacs writes"; ci-pipeline, "Task conformance"; tasks.md group 7 |
| C6 | Open item 3, earlier date | tasks, "Task dates…" |
| C7 | Open item 4, capabilities | proposal, "Capabilities" |
| C8 | A stale reference to the Recent tab in `journal-today` | journal-today, "Departures from the design on Today" › C11 |

## This PR (spec only)

- Adds `openspec/changes/add-tasks-tab/` (proposal, design, tasks, this file and seven delta specs) and the version bump; no application code.
- Verification: `openspec validate --all`, `npm run lint`, `npm run hygiene`, and the CI checks on the head (recorded in the PR and the card).
- Multi-review by subagents (completeness against the decision notes, testability of each scenario, consistency with existing specs): see below.

## Verdicts

- dev: proceed to Mason's review with seven open points; apply not started.
- Independent review: (filled in below after the multi-review run)

## Apply log

Build 1 of 2 (card "org-roam-pocket: Tasks build 1/2: task extraction, /api/tasks, Emacs conformance (add-tasks-tab groups 1, 2, 7) (t_4f904088)"): tasks.md groups 1, 2 and 7. Mason's answers to the open questions, as recommended: `org-log-done 'time` accepted as Doom's default, live value not checked (recorded in `fixtures/tasks/README.md`); tag re-padding difference accepted; Undo is a second commit; tags stay off rows; `#/recent` opens Find; Done list flat, 50; the editor-toggle CLOSED gap is a separate follow-up.

Material changes to the plan, found by running the oracle (dev's call, within the spec's own rule that Emacs is the reference; the Multi Review of this PR checks them, see the PR):

- **A column-0 star inside a block is a heading.** The oracle reads `* TODO` at column 0 between `#+begin_src` and `#+end_src` as a headline (Org looks for the block's closer only up to the next heading), and the read view's parser agrees, so the spec sentence "a `* ` line inside a block is not a heading" held only for indented or comma-escaped lines. The requirement, the scenarios, AC2 and task 1.2 now say so; the fixture `extraction/blocks.org` holds both kinds and the oracle agrees on every line.
- **Removing a stale CLOSED leaves one space, not two.** The conformance run found two cases (a stale stamp last on the planning line, or between SCHEDULED and DEADLINE) where the first implementation left a doubled or trailing space; fixed in `completeTask`, covered by the table rows "stale CLOSED last / in the middle" and fixtures 13 to 16.
- **Digit priority cookies are left out of the fixtures.** With org-roam's `compat` package loaded (the oracle image loads it), the pinned Org reads `[#1]` and a cookie not directly after the keyword differently from plain Org; this is a quirk of the oracle's library mix, not documented Org or app behaviour, so those two headings are not in `fixtures/tasks/notes/extraction/priorities.org`. The app keeps the read view's rule (one letter or digit).
- **`GET /api/tasks`** serves what `/api/index` serves in the same situations (no 503 of its own: a failed refresh is retried first, then the last good list is answered).
- **Client API** (`getTasks?`, `tasksQuery`, `kv/tasks`) is optional on `NotesApi` so test doubles of other screens stay untouched; the tasks query is read again on every mount (`staleTime: 0`), because any write anywhere can change the list.
- **Multi Review round 1 fixes** (subagent lenses, read-only plus a mutation lens): a last heading with no final break in a lone-CR file got an LF stamp line (now the file's first break is used); `completeTask` now returns null for a task whose SCHEDULED or DEADLINE has a repeater, because Emacs shifts the date and keeps the keyword for those (D3, last rows) and the function must never write bytes Emacs would not; the conformance runner exits 2 instead of printing PASS when it compared nothing; `crypt` among the `#+filetags` is now covered by a unit test and by `extraction/tags-file-crypt.org`.
- **Known gap, said plainly:** Undo has no oracle comparison (it is the exact inverse of the app's own completion, proved by the round-trip property test); the sidecar only applies `org-todo 'done`.

Build 2 of 2 (card "org-roam-pocket: Tasks build 2/2: Tasks screen, nav swap, completion UI (add-tasks-tab groups 3-6, 8), stacked on build 1 (t_0bd7aea1)"): tasks.md groups 3, 4, 5, 6 and 8, PR stacked on build 1. Material decisions and changes, found while building and by the Multi Review (subagent lenses: correctness, test quality with mutation runs, accessibility, design fidelity against the v3 captures, conventions; two rounds):

- **Entry-chunk allowance.** The Tasks tab cost 1,060 B gz in the entry chunk net of the removed Recent screen (CI: 179,286 B, 4,788 B over the baseline), more than the Recent slot's 300 B. `e2e/bundle-size.spec.ts` replaces that slot with `TASKS_TAB_GZ = 1_400` (1,100 B more than before); the screen and the completion code are separate lazy chunks (tasks.md 4.7).
- **A refused completion is a row state; a refused Undo is a toast.** "The heading moved" shows "This task changed. Refresh and try again." in the row (spec scenario); Undo refused ("Changed meanwhile") uses the toast, as that scenario says.
- **The read-only tap text is always the fixed sentence;** the server's own message is shown in the shell's banner only.
- **Completion registers as an in-flight save** (`beginSave`) and ignores a second tap on a task that is completing or lingering, like every other writer.
- **Focus** moves to the next row's checkbox (else the previous, else the view switch or the heading) when the focused row leaves after its linger; it is never taken from elsewhere.
- **Assumption beyond the spec:** when every task is closed (no open task anywhere) a lone Done chip is shown so the Done list stays reachable; the spec's "no chips" sentence covers the "Nothing due" case with tasks in Backlog and does not say what a list of only closed tasks shows. Reversible; one condition in `TasksScreen.tsx`.
- **Date phrase** keeps `white-space: nowrap` and scrolls inside its own box when the phrase alone is wider than its line (320px at 200% text); a pure wrap made the 200% sweep fail with sideways page scroll. Not ideal; recorded as a follow-up.
- **Dev fixtures** live in `fixtures/tasks-garden/` and are seeded only by the Tasks e2e and the screenshot script (`seeds` option of the harnesses); putting them in the shared `read-view` and `journal-days` dirs broke eleven existing tests and `screenshots-today`.
- **Checkbox name** is "Mark done: <title>" / "Not available: <title>" (spec); the e2e conflict row is staged by intercepting the save (409 once) because the git-based conflict harness targets another heading.
- **Screenshots:** S01 to S14 in `docs/screenshots/tasks-tab/` (50 files). S01 at 390 shows 5 whole rows on the first screen, not the design's 6: the fixture has ten overdue tasks, so the 5-row cap and "Show 5 more" take the sixth slot (a fixture difference, not a layout change).
- **Local-only failures, not from this change:** `e2e/smoke.spec.ts` (Control+End in the editor fails on macOS Chromium, passes in CI on Linux; fails identically on build 1) and `screenshots-batch13` overlap check (identical on build 1 locally). CI is the authority.
- **Verdicts:** dev: proceed to Mason's review; independent Multi Review lenses: round 1 found six blocking items (all fixed), round 2 found one test-pinning gap (fixed) and the all-closed question above (logged as an assumption).

**Round 3 (review of PR #86, head f003ee3):**

- **Line-2 separator.** The "·" before an item now travels with that item (a nowrap span: `·&nbsp;` + item, with a breakable space before it), so no line of line 2 ends with "·". A wrapped item may start a line with "·"; accepted as the reviewer's own suggested form. Guarded by the e2e "no line of a row's second line ends with a dot" (320, 390, 1280; 100% and 200% text), which failed on the old markup at 320px.
- **Accepted by Mason (2026-12-20):** (1) the lone Done chip when only closed tasks exist stays; (2) at 320px with 200% text the date phrase scrolls inside its box. Both are final, no longer open assumptions.
- **Verdicts:** dev: proceed; delta Multi Review (correctness/conventions, test quality, a11y): clean.
