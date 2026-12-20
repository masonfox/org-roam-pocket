# Design

## Context

The design gate is closed (card t_74177798): Variant A, mockup v3, Q1 to Q19 resolved as recommended in `decisions-v1.md`, `decisions-v2.md` and `decisions-v3.md`, plus two build-time fixes. See `proposal.md` for the why and `specs/tasks/spec.md` for behaviour; this document records how, and the evidence behind the two questions the design left open. Every file reference below is to `main` at the base commit named in `decision.md`.

The prototype used for the design captures (a throwaway worktree, never pushed; reference only, not code to merge) is branch `tmp-t_74177798-agenda-proto`, commits `0c160ea` and `f7dfcdb` on `52bf27e`. It holds `apps/web/src/tasks/{model,fixtures,TasksScreen}.tsx`, a nav swap, one icon and two capture scripts. Its `model.ts` (grouping, `dueOffset`, `relative`, `plan`) is a good starting point for the web model; its fixtures are hard-coded and are not reused.

Notes today hold very few TODOs. The list must be whole at one task and cheap at a few hundred.

## Goals / Non-Goals

**Goals:**
- A Tasks tab that replaces the phone Recent tab and gives the sidebar a Tasks entry, with the approved Agenda | Backlog design.
- One-tap completion that produces the bytes Emacs would produce, proved against the pinned oracle.
- A task list that is fast to build, fresh after every pull and write, and readable offline.

**Non-Goals** (each also a line in the tasks spec "Limits of the first version" or an Open Question):
- Repeating tasks (date shift, `LAST_REPEAT`), offline completion queue, an overdue badge, warning periods, time of day, rescheduling, adding tasks, other keyword transitions.
- An Agenda glance on Today (variant B), Sepia/generated-theme and iPad captures (themes follow tokens; checked in apply, see `tasks.md` 8.2).
- Changing the note editor's TODO toggle.

## Decisions

### D1. Indexer findings: the indexer exposes none of what Tasks needs, so the extraction is part of this change

Question 1 of the card, answered from the code on `main`:

| Needed per heading | Indexer (`packages/org/src/indexer.ts`) | Read-view parser (`packages/org/src/render.ts`) | Served index (`apps/api/src`) |
| --- | --- | --- | --- |
| TODO keyword | Not kept. `parseHeading` (l.207) recognises `TODO_KEYWORDS` (l.66) only to drop the keyword from the node title. | Yes. `splitHeading` (l.389) gives `keyword` for `[A-Z]+` words in `TODO_KEYWORDS`; `DONE_KEYWORDS` (l.417). | No. |
| Priority `[#A]` | Not kept (`PRIORITY_RE` l.127 strips it). | Yes (`PRIORITY_RE` l.156; one `[A-Za-z0-9]`). | No. |
| SCHEDULED / DEADLINE / CLOSED | Planning line only recognised so a heading's `:ID:` drawer can follow it (`PLANNING_RE` l.108, `findHeadingIdDrawers`); no dates read. | Planning line parsed into `PlanningItem {keyword, ts: Inline[]}` (l.56, `planning()` l.944); the date is the raw text of a `timestamp` inline (l.42, l.296). No date, repeater or warning period is parsed anywhere. | No. |
| Repeaters (`+1w`, `.+1d`, `++1m`) | No. | No (raw text only). A repo-wide search for repeaters finds nothing. | No. |
| Own tags | Parsed for every heading in pass 1 (`Heading.tags`, l.180) but kept only for ID headings. | Yes (`heading.tags`). | Node `tags` only, for ID headings and file nodes. |
| Inherited tags (file-level and parent headings) | Computed for **heading nodes only**: file tags minus `crypt`, ancestors' tags minus `crypt`, own, de-duplicated (l.534 to l.552). A heading without its own `:ID:` is not a node and gets no record. | File tags are in `doc.header.fileTags` (l.114, l.867); no ancestor chain. | No. |
| A stable heading reference | Numbers headings by its own block rules in pass 1; nothing ties that numbering to `?h=`. | The numbering `?h=<n>` (`nav.ts`), `findSection`, `TopicTarget` (`journal.ts` l.356) and search's `headingIx` all use. | No. |
| A route for it | n/a | n/a | `ServedIndex.snapshot()` (`notes.ts` l.159) is nodes and links; `GET /api/index` and `GET /api/offline` carry no task data. |

The offline copy does carry every file's text (`GET /api/offline`, capped at `COPY_MAX_CHARS`, `offline/cache.ts` l.38), so a client could derive tasks from it; rejected, because the copy is a background best-effort download, it is cut off at 20 M characters, and it would make every client re-parse every note.

**Decision.** Add `packages/org/src/tasks.ts`, a pure function `extractTasks(text, file, note)` built **on `parseOrgDocument`** (the read view's parser), not on the indexer's pass 1: the read view's numbering is what `?h=`, `findSection` and `headingSections` already use, so a task's ordinal is correct by construction and a `* TODO` line inside a block is excluded the same way. It adds what neither parser has: a date parser (SCHEDULED, DEADLINE, CLOSED; day, optional time, repeater `+`/`++`/`.+` with unit, warning period `-Nu`, ranges by their start), the tag inheritance rule copied from the node rule (file tags minus `crypt`, ancestors minus `crypt`, own), the heading path and the heading line as written. The indexer's TODO-keyword set is the only thing shared, and it is already imported by `render.ts`.

The dependency on two parsers agreeing is covered by the oracle (D3), not by an assumption.

### D2. The task list is served with the index and cached with it

`ServedIndex.rebuild` (`notes.ts` l.142) already holds every file's text and commit; it also runs `extractTasks` there, so the list is built from the same commit as the nodes and rebuilt on every pull and write (note-index "Index freshness"). It is served by one new read route, `GET /api/tasks`, as `{rev, builtAt, tasks[]}`; `GET /api/index` is unchanged (nodes and links stay the org-roam comparison). The client fetches it with the index, stores it in the same IndexedDB `kv` store as the index (`offline/cache.ts`), and reads it from there when there is no answer at all, marked `fromCache` like the index. Rebuild cost: the read view's parser over about 100 notes is expected to add well under the existing one-second budget; task 2.4 measures it and the spec scenario "Rebuild time" fails the task if not.

Rejected: tasks inside `/api/index` (a bigger payload for every screen that reads the index, and it mixes a non-org-roam dataset into the snapshot the conformance run compares); full-text store (SQLite FTS holds text for search, not structure).

A **task** is `{noteId, noteTitle, journal, file, ordinal, line, keyword, priority, title, tags, scheduled, deadline, closed, path}`, where `scheduled`/`deadline`/`closed` are `{date, time?, repeater?, warning?}`. A task is addressed by `{noteId, ordinal, line}`; there is no heading ID (most task headings have no `:ID:`).

### D3. Completion bytes, settled by running Emacs (open item 2)

**Oracle used for this evidence:** headless GNU Emacs 30.1 in a throwaway `debian:trixie-slim` container (not committed, not left running), org-mode at the commit pinned in `conformance/sidecar/pins.txt` (`e24d7f83…`, Org 9.8.13), the sidecar's Doom keyword sequence (`TODO PROJ LOOP STRT WAIT HOLD IDEA | DONE KILL`), `org-log-done` set to `'time`, `current-time` fixed to 2026-12-20 13:42 so the output is reproducible. Each case is `org-todo 'done` on the heading. Results (a line break is `\n`):

| Case | Before | After (Emacs) |
| --- | --- | --- |
| No planning line, property drawer | `* TODO Order seed potatoes\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n` | `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42]\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n` |
| No planning line, no drawer | `* TODO Order seed potatoes\nbody\n` | `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42]\nbody\n` |
| Level 2 and level 3 headings, no planning line | `** TODO …\nbody\n` | the stamp line has **no indentation**: `** DONE …\nCLOSED: [2026-12-20 Sun 13:42]\nbody\n` |
| SCHEDULED only | `* TODO Order seed potatoes\nSCHEDULED: <2026-12-20 Sun>\nbody\n` | `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n` |
| DEADLINE only | `DEADLINE: <2026-12-24 Thu>` | `CLOSED: [2026-12-20 Sun 13:42] DEADLINE: <2026-12-24 Thu>` |
| Both, SCHEDULED first | `SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>` | `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>` |
| Both, DEADLINE first | `DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>` | `CLOSED: [2026-12-20 Sun 13:42] DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>` (existing order kept) |
| Extra spaces between items | `SCHEDULED: <2026-12-20 Sun>   DEADLINE: <2026-12-24 Thu>` | `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>   DEADLINE: <2026-12-24 Thu>` (the existing spacing is kept; one space after the stamp) |
| Indented planning line | `** TODO …\n   SCHEDULED: <2026-12-20 Sun>\n   body\n` | `** DONE …\n   CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\n   body\n` (indent kept) |
| Time of day, warning period, range | `<2026-12-20 Sun 09:00>`, `<… -2d>`, `<…>--<…>` | untouched, stamp first |
| Stale CLOSED, open keyword | `SCHEDULED: <2026-12-20 Sun> CLOSED: [2026-12-01 Tue 08:00]` | `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>` (replaced, moved first) |
| Blank line before SCHEDULED | `* TODO …\n\nSCHEDULED: <2026-12-20 Sun>\n` | `* DONE …\nCLOSED: [2026-12-20 Sun 13:42]\n\nSCHEDULED: <2026-12-20 Sun>\n` (not a planning line, so a new line) |
| `CLOSED:` inside the body | `body CLOSED: [2026-12-19 Sat 08:00]` | untouched |
| Keyword WAIT, IDEA | `* WAIT …` | `* DONE …` (every open keyword goes to DONE) |
| Priority and tags | `* TODO [#A] Order seed potatoes :garden:errand:\nSCHEDULED: <2026-12-20 Sun>\n` | `* DONE [#A] Order seed potatoes<pad>:garden:errand:\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\n` where `<pad>` is Emacs's re-alignment of the tags (see below) |
| Undo (`org-todo` back to TODO) | the DONE result above | `* TODO …`, CLOSED removed, SCHEDULED kept; a line that held only the stamp is removed |
| Repeating (+1w, .+1d, ++1m, and LOOP with a repeater) | `SCHEDULED: <2026-12-20 Sun +1w>` | keyword back to `TODO`, date shifted (`<2026-12-27 Sun +1w>`), a `:PROPERTIES: :LAST_REPEAT: [2026-12-20 Sun 13:42]` drawer added, no CLOSED: why completion is disabled for these in v1 |
| LOOP without a repeater | `* LOOP …\nSCHEDULED: <2026-12-20 Sun>` | an ordinary completion to DONE; the app still treats LOOP as repeating and disables it (decisions-v1 #7) |

What this settles: the stamp is `CLOSED: [YYYY-MM-DD Dow HH:MM]`, an inactive timestamp with 24-hour time and an English day abbreviation; it is the **first** item on the planning line, before SCHEDULED and DEADLINE; with no planning line it is a new line directly under the heading, above any property drawer, unindented; existing items keep their order, spacing and indentation; a stale stamp is replaced. The app sets the day abbreviation itself from English names, whatever the device locale, and the time from the device clock at the tap.

Two things the oracle exposed and the spec handles:
- **Tag re-alignment.** Emacs re-aligns the tags column of a heading when its state changes (the run above padded the tags out to Org's default column). The app does not: "SHALL NOT reformat text the user did not change" (`note-editor`) wins, and padding depends on `org-tags-column`. The conformance comparison normalises the whitespace between a title and its tags and nothing else (`ci-pipeline` "Task conformance").
- **The premise.** `org-log-done 'time` is the card's premise for Doom's behaviour. The maintainer's own Emacs `config.el` sets none of `org-log-*`, `org-tags-column`, `org-auto-align-tags`, `org-adapt-indentation` or `org-todo-keywords` (searched), so Doom's module defaults decide, and I could not read Doom's org module here (the checked-out Doom core has no `modules/lang/org`). Open Question 2 asks Mason to confirm with one command; the conformance tasks (`tasks.md` 7.1 and 7.3) pin the oracle to `'time`.

The editor's TODO toggle (`editor/commands.ts` `cycleTodo`) writes `DONE` with **no** stamp; so a task finished from the editor looks different from one finished here or in Emacs (Open Question 4).

### D4. Completion goes through the existing note save, spliced on the client

Alternatives: (a) a new server route that applies the heading edit to the server's HEAD text; (b) the client splices into the note text and calls `POST /api/notes/:id/save` (`server.ts` l.850) with `baseRev`, as the section editor does. Chosen: (b). The server already three-way merges a stale base, opens a conflict only for overlapping lines, commits with the standard message and trailer and handles Not synced; the Today section edit and the note editor use it today. A new route would repeat all of it. The task row already carries the revision it was listed at; before writing, the client reads the note at the server's current revision (`GET /api/notes/:id`, cached when offline but writes are off then), finds the heading with `findSection({ordinal, line})` (`journal.ts`), and refuses to write when it does not match ("This task changed"). The pure function `completeTask(text, section, now)` in `tasks.ts` returns the new text; `undoCompletion(text, completed)` returns the inverse.

No draft is written for a completion (it is one atomic edit, not typing), so a failed attempt leaves nothing to restore. A save that gets no answer at all is treated as unknown: the row re-reads the note, and if the heading is already DONE with a stamp from this tap it is shown completed, else the attempt is offered again. Idempotence comes from the heading check, not from a queue ID.

### D5. Undo is a second commit, not a revert

Undo writes the inverse edit through the same path as a new commit. Rejected: resetting or reverting history (the push rule is fast-forward only, and another device may already have pulled the first commit). Cost: two commits for a completed-then-undone task. Undo is refused when the section no longer equals the bytes the completion wrote, so an Emacs edit in between is never overwritten.

### D6. Dates, today and the groups

"Today" is the device's local calendar date (`journal-today` "Date source" uses the same). Offsets are calendar-day differences from local midnight, so a DST change never moves a date. Groups: Overdue (offset < 0), Today (0), Next 7 days (1 to 7), Later (> 7), undated. Relative wording follows the prototype's `relative()` (today, tomorrow, `N days overdue`, `in N days` below 14 days, `in N weeks` below 60, `in N months`). Grouping logic lives in `apps/web/src/tasks/model.ts` (it depends on the device date); extraction lives in `packages/org`.

### D7. State of the screen

View, filters, expanded notes and "Show N more" are component state and reset when the screen unmounts (Q18, and Q9 as restated in decisions-v3). Rejected: persisting them (not asked for, and a stale expanded state across sessions is clutter).

### D8. Components: used and new, and no new tokens

Used as they are (from the prototype's imports and the app): `SegmentedControl` (Find's own), `Chip`, `Sheet` (tag sheet), `EmptyState`, `Button`, `Toast` (with its action), `TypeLabel` (journal), `TodoKeyword` (`read/OrgView.tsx`, keyword text in `--org-todo` / `--org-done`), the shell's eyebrow, `TabBar`, `Sidebar`, `RecentList` (stays in the sidebar), the offline "From cache" line pattern, the blocked-checkout banner (`AppFrame.tsx`, word for word).

New, each derived from an existing pattern: `TaskRow` (two lines, the app's list-row hairline), `TaskCheckbox` (a 44px target around the read view's 20px list-checkbox box; dimmed 50% when disabled; 2px dashed when repeating), `GroupHeader` (sticky, opaque, `--muted`), the date phrase (`white-space: nowrap` on the phrase so it wraps as a whole; `font-semibold` for today; overdue colour `--status-conflict`), `NoteGroup` (a collapsible note header with its count, for Backlog), `ShowMore`, the Backlog link, and one tab icon (check in a circle). **No new token and no new visual language.** The two approved build-time fixes are CSS on the date phrase.

Bundle: the entry chunk has a 2 KB-per-slice budget (`e2e/bundle-size.spec.ts`; the Recent tab already needed a 300 B allowance). The Tasks screen loads lazily (as `SectionEditor` does), so only the route entry, the icon and the nav change land in the entry chunk; the Recent tab's code leaves it, which offsets the addition.

### D9. Navigation and routes

`ROUTES` (`nav.ts` l.10) becomes `['today', 'find', 'new', 'tasks', 'more']`; `recent` is removed, and so is the now-unused `tabOnly` flag and the Sidebar filter that read it (`Sidebar.tsx` l.70). `RecentScreen.tsx` is deleted; `RecentList.tsx` stays for the sidebar. `#/recent` joins the router's legacy URL table (`router.test.tsx`) and resolves to Find. The sidebar's Recent list and Find's default list already draw one `recent` array (`AppFrame.tsx`), so "same notes, same order" holds by construction and is asserted.

### D10. Conformance and the oracle

The sidecar (`conformance/sidecar/sidecar.el`) gains a task dump: for every headline `org-element-map` yields keyword, priority, title, `org-get-tags` with inheritance (the same `org-tags-exclude-from-inheritance` the sidecar sets), and the SCHEDULED, DEADLINE and CLOSED timestamps' date, time, repeater and warning. The completion cases of D3 become fixture files in `fixtures/tasks/notes` (synthetic); for each, the sidecar applies `org-todo 'done` with `org-log-done 'time` and a fixed clock and prints the buffer; the runner compares it with `completeTask` at the same instant. The oracle image is rebuilt only when `sidecar.el` changes (the existing CI step), and the pins do not change.

### D11. Out of scope, as named lines

- `ARCHIVE`-tagged headings are listed like any other (Emacs agendas skip them by default; v1 does not special-case them; closed ones are hidden anyway).
- Files with no file-level node are not notes in this app (`note-index`), so their tasks are not listed.
- Checkbox keywords and OKAY, YES, NO are not tasks.
- Sepia and the generated theme families, iPad 820px and 200% text were not captured at the design gate; they are covered by the existing theme and layout specs and checked in apply (`tasks.md` 8.2).
- SCHEDULED versus DEADLINE are told apart by the words "Sched" and "Due" alone: v1's glyph and weight cues went with the old labels (decisions-v3, Q14).
- Heading paths inside an expanded Backlog note are shown in full; v1's "…" shortening is dropped (decisions-v3, "Changed vs decisions-v1 / v2").
- The Done chip's own presentation beyond "a flat list, newest first, 50" is a build-time visual decision (Q16).
- Keyword red versus overdue red stays as it is (Mason, 2026-12-20).
- The selected filter chip keeps the app's own ink-filled look, identical to Find's type chips (Q12); changing it is an app-wide chip change, not a Tasks decision.

### D12. Overlap with `t_d4ab4d12` (Today redesign, PR #81)

PR #81 ("Today view redesign: right-pinned ghost actions, marker gutter, nesting style T2") was open when this was written and merged to `main` as `946359d` before handoff, with no version bump and no OpenSpec change. It touched `TodayScreen.tsx`, `DayNav.tsx`, `IconButton.tsx`, `icons.tsx`, `tokens.css`, `app.css` and Today's tests and docs. This change does not touch Today, `DayNav`, `IconButton`, `tokens.css` or `app.css`. The overlaps:
- `components/icons.tsx`: #81 added two lines there and is now on `main`; the apply branch starts from a `main` that has them. Still a collision hotspot if another card adds icons meanwhile.
- The shell (`nav.ts`, `AppFrame.tsx`, `Sidebar.tsx`, `TabBar.tsx`): #81 did not touch them. Apply should still start from a fresh `main`.
- `package.json` / `package-lock.json` version: #81 did not bump, so main was still 0.3.13 at handoff and this PR's 0.3.14 stands; any other PR that bumps first makes this one re-read main's version.
- Look: Tasks reuses `SegmentedControl` (Find's) and the row hairline; #81 restyled Today's row markers and the ghost actions and added to the shared `IconButton`. The apply card re-captures the Tasks screens against `main` as it is then (`tasks.md` 8.2), so a changed `IconButton` or token shows up in the screenshots.

## Risks / Trade-offs

- **`org-log-done` premise unverified against Mason's live Emacs** → Open Question 2; the oracle pins `'time`; if his value differs, only the fixture's setting and one spec sentence change.
- **Tag padding differs from Emacs on tagged headings** → accepted and documented; Emacs re-pads on its next edit of that heading; the comparison normalises only that whitespace.
- **Two parsers must agree on headings (read view vs Emacs)** → the oracle compares every fixture heading; edge fixtures (blocks, drawers, `COMMENT`) are included.
- **Clock skew** between phone and the stamp's meaning → the stamp is the device's local time, as Emacs stamps with its own machine's; acceptable for one user.
- **Task list size on a large notes tree** → built with the index, one payload; measured in `tasks.md` 2.4; the 5-row cap keeps the DOM small.
- **Sticky headers in an iOS safe-area inset** were not verified on a device at the design gate → an explicit manual check in `decision.md` (AC7).
- **Heading changed under the user** → the exact-line check refuses the write; the user sees "This task changed" and a refresh.
- **Removing the Recent tab** is reversible by reverting this change; no stored data depends on it.

## Migration Plan

No data migration. The task list is derived and rebuilt on the first index after deploy. The Recent tab's removal and `#/recent` aliasing ship together with the tab. Rollback is a revert of the apply PR.

## Open Questions

These need Mason (each has a recommendation) and are repeated in the hand-off:

1. **Tags on rows.** The approved `decisions-v3.md` drops tags from rows entirely (my call at the time: under a tag filter every row has the tag, and the filter chips say so). The card summary says tags appear while a tag filter is active. The spec follows the approved artifact. *Recommend:* keep tags off rows.
2. **Is `org-log-done` `'time` in your live Emacs?** Run `M-: (list org-log-done org-log-into-drawer org-tags-column org-auto-align-tags org-adapt-indentation)` and tell me the result. *Recommend:* accept `'time`; the fixture pins it.
3. **Tag padding.** Emacs re-pads a heading's tags when its state changes; the app will not. *Recommend:* accept the difference.
4. **The editor's TODO toggle writes DONE with no CLOSED stamp**, so completion from the editor and from Tasks differ. *Recommend:* a small follow-up change to stamp CLOSED in the toggle; out of scope here.
5. **`#/recent` opens Find.** *Recommend:* yes.
6. **Done list shape** (Q16): a flat list of the 50 most recently closed. *Recommend:* as specified; the visual can still change at build time.
7. **Undo is a second commit.** *Recommend:* yes (no history rewriting).
