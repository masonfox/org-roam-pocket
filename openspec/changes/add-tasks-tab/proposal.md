# Proposal: add-tasks-tab

## Why

Ticking a task done on the go is the most common phone action the app cannot do yet. The MVP left agenda and task views out on purpose and the app-shell spec reserves room for them ("tasks and agenda") without a redesign. The notes already carry Doom TODO keywords and SCHEDULED/DEADLINE lines, and the read view renders them, but nothing lists them across notes and nothing writes a completion.

Mason approved the design on 2026-12-20 (card t_74177798, mockup v3 plus the Q1 to Q19 answers in `decisions-v1.md`, `decisions-v2.md` and `decisions-v3.md`): a **Tasks** tab with an **Agenda | Backlog** switch and two-line rows. This change writes that design into spec, settles the two evidence questions the design left open (what the indexer exposes, and what bytes a completion writes), and plans the work. It is spec only: no application code is written under this change until the plan is accepted and applied.

Mason's real notes hold almost no TODOs today, so the list must start from nothing and stay small and fast as it grows. The Agenda shows dated tasks only, so its length does not grow with the backlog.

## What Changes

- **New area, Tasks.** Tasks takes the Recent tab's slot on phones: Today, Find, New, **Tasks**, More. The desktop sidebar gains a Tasks entry and keeps its Recent list. Recent notes become Find's default state on phones (Find already shows them; the Recent tab and its `#/recent` screen are removed, and `#/recent` opens Find).
- **Agenda | Backlog** (the app's own `SegmentedControl`, Agenda by default).
  - Agenda: Overdue, Today and Next 7 days, all expanded, with a quiet link to Backlog at the foot ("Backlog · N later · M undated").
  - Backlog: Later, then undated tasks grouped by source note, collapsed, the note with the most open tasks first.
- **Two-line rows**: checkbox, keyword, title / `[priority]` note · date with relative wording. Tags are not shown on rows. Groups cap at 5 rows with "Show N more"; group headers stay pinned while scrolling.
- **Completing a task** is a checkbox tap that writes one atomic edit (keyword to DONE plus a `CLOSED:` stamp, byte-for-byte what Emacs writes with `org-log-done 'time`), through the existing note save path, with an Undo toast that names the task. Completion is disabled, not hidden, for repeating tasks (including LOOP), offline (no queue in v1) and read-only mode. A conflict shows in the row with Review / Try again.
- **Index work (needed, scoped here).** The indexer does not expose per-heading keyword, priority, dates, repeaters or inherited tags (see design.md D1). This change adds a task extraction in `packages/org`, serves the list with the index, caches it on the device, and compares it with the Emacs oracle in `conformance`.
- Build-time fixes Mason approved: the date phrase never breaks at a "·"; "Due today" gets a heavier weight, not the overdue colour.
- Version bump: one patch above main's current version (see `decision.md`; the PR carries it, the apply PR does not need another).

## Capabilities

### New Capabilities

- `tasks`: the Tasks area: what counts as a task, Agenda and Backlog, rows, groups, filters, empty states, completion with Undo, disabled and conflict states, the Done list.

### Modified Capabilities

- `app-shell`: "Phone navigation" (Tasks replaces Recent; `#/recent` opens Find), "Wide navigation" (sidebar gains Tasks), "Empty states" (Tasks added).
- `search`: "Recent notes by default" (Find's default list is the one Recent list; on phones it is the only place Recent lives).
- `note-index`: ADDED "Task extraction" (the per-heading task list, its inherited tags, ordinals that match the read view, freshness).
- `offline-queue`: ADDED "Tasks are readable offline" and "Completing a task needs a connection".
- `sync-and-conflict`: ADDED "A task completion is a note save" (same commit format, three-way merge, conflict handling).
- `ci-pipeline`: ADDED "Task conformance versus the Emacs oracle".
- `journal-today`: "Departures from the design on Today", the C11 scenario's reason (it still said phones get a Recent tab).

`note-editor` is not changed: the editor's TODO toggle keeps writing DONE without a CLOSED stamp (design.md, Open Questions).

## Impact

- `packages/org/src/tasks.ts` (new: extraction, date parsing, completion and undo as pure functions), `apps/api/src/notes.ts` and `server.ts` (the served task list), `apps/web/src/api` and `offline/cache.ts` (client, device cache), `apps/web/src/tasks/` (screen), `apps/web/src/shell/{nav.ts,AppFrame.tsx,Sidebar.tsx,TabBar.tsx}`, `router.tsx`, `components/icons.tsx` (one icon), removal of `shell/RecentScreen.tsx`.
- `conformance/sidecar/sidecar.el` and `conformance/src` (task dump and comparison), a synthetic fixture corpus `fixtures/tasks/notes`, CI `conformance` job gains steps.
- Tests: new unit, API, e2e and conformance tests (named in `decision.md`); `e2e/recent-tab.spec.ts` and the Recent-tab tests are replaced.
- No new runtime dependency, no token change (the existing tokens and components cover every state, see design.md D8), no change to how notes are written apart from the completion edit.
- Overlap with `t_d4ab4d12` (Today redesign, PR #81): see design.md D12. It touches `TodayScreen.tsx`, `DayNav.tsx`, `IconButton.tsx`, `icons.tsx`, `tokens.css`; this change touches `icons.tsx` (one added entry) and the shell files above, not Today.
