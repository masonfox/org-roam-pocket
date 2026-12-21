# Tasks

Replaces the old Recent tab (`#/recent` now opens Find). Approved design:
`decisions-v1.md` through `decisions-v3.md` (round 3 is current) and the
`mockup-v3-captures/*.png` gallery. Code: `apps/web/src/tasks/` (`model.ts`,
`TasksScreen.tsx`, `completion.ts`), `packages/org/src/tasks.ts`
(`extractTasks`, `completeTask`, `undoCompletion`, `completionEdit`,
`closedStamp`), `GET /api/tasks`. No new tokens or components: it reuses
`SegmentedControl` (Find's), `Chip`, `Sheet`, `EmptyState`, `Toast` and the
row hairline.

## What the tab does

A **SegmentedControl** switches between two views, Agenda (default) and
Backlog:

- **Agenda**: Overdue, Today, Next 7 days, grouped headers, dated tasks only.
  At the foot, a quiet one-line link into Backlog ("Backlog · 5 later · 18
  undated"; a zero part is dropped, e.g. "Backlog · 2 later").
- **Backlog**: Later (more than 7 days out), then Unscheduled tasks grouped
  by source note, collapsed ("Raised bed layout" with its open count).
  Expanding a note lists its tasks indented under it, by heading path.

Both views end with a **Done** chip and count; Done is a flat list of the 50
most recently closed tasks, newest first by `CLOSED`, with a count of every
closed task (not just the 50 shown).

**Rows** are two lines. Line 1: checkbox, keyword, title (the keyword keeps
its own column, so a wrapped title keeps one left edge). Line 2: where the
task lives, then the date with its relative wording merged in ("Raised bed
layout · Due Dec 17 · 3 days overdue"); a priority cookie (`[#A]`) starts
line 2 when present. Tags are not shown on rows (they are still the filter's
currency: the tag sheet shows them with counts, and under an active tag
filter every visible row already carries it). Tapping a row opens the note
at that heading (`?h=<ordinal>`); only the checkbox completes the task.

**Groups** longer than 5 rows show "Show N more" (and "Show fewer" once
open); a group exactly one over the cap shows all 6 rather than hiding one
row to reveal one. Group headers are pinned (`position: sticky`) and release
when their group ends. "Show N more" state and expanded Backlog notes reset
on leaving the screen (session only).

**Filters**: a tag sheet (first chip; AND across tags, inherited tags
included, removable chips listed first), then one chip per keyword present
in the current view with that view's own counts, then Done. Chips apply
within the current view only. No match shows an empty state.

**Completion**: tapping the checkbox saves immediately (no draft, no
editor). The row lingers 4 seconds struck through as DONE before leaving its
group, counts drop at once, and a toast ("Marked DONE: <title>") offers
**Undo** (a second save, not a history revert). The exact bytes written are
below.

**Disabled states**:

- **Repeating** (a repeater on either date, or keyword `LOOP`): the checkbox
  is dimmed and dashed, a "repeats +1w" chip shows, and a tap gives an inline
  reason instead of writing. Emacs would shift the date and add
  `LAST_REPEAT` instead of stamping `CLOSED`; v1 does not do that, so
  completion is disabled for these tasks entirely.
- **Offline**: no write and no queue entry; "Completing needs a connection."
  The list itself still reads from the device cache, under a "From cache"
  line, and re-enables on reconnect.
- **Read-only** (saving paused): no write; "Saving is paused, so tasks can't
  be completed." plus the shell's existing read-only banner.
- **Conflict**: an overlapping change elsewhere shows "Not completed: this
  note changed on another device." in the row, with Review (opens the
  conflict view) and Try again (re-reads and repeats).

**Empty states**: brand-new (no tasks anywhere: no switch, no chips, just
"No tasks yet…"), Agenda empty with Backlog not ("Nothing due…" plus an
"Open Backlog" button, no chips), and Backlog empty. The switch and chips
appear with the first task.

**Offline reading**: the task list is fetched and cached alongside the
index (`kv/tasks` beside `kv/index`), so Agenda and Backlog read from the
device when there is no network, marked from the cache; completion itself
stays disabled offline (see above).

## Completion: the exact bytes

Settled by running headless Emacs as an oracle (design.md D3: Org 9.8.13,
`org-log-done 'time`, clock fixed to `2026-12-20 13:42`). `completeTask`
reproduces Emacs's `org-todo 'done` byte-for-byte except tag padding (next
section). Each row is one case; `Before` and `After` show only the planning
area, `\n` is a line break.

| Case                                                       | Before                                                                    | After                                                                                                                                                              |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No planning line, property drawer                          | `* TODO Order seed potatoes\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n` | `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42]\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n`                                                          |
| No planning line, no drawer                                | `* TODO Order seed potatoes\nbody\n`                                      | `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42]\nbody\n`                                                                                               |
| Level 2/3 heading, no planning line                        | `** TODO …\nbody\n`                                                       | the stamp line has **no indentation**: `** DONE …\nCLOSED: [2026-12-20 Sun 13:42]\nbody\n`                                                                         |
| SCHEDULED only                                             | `SCHEDULED: <2026-12-20 Sun>`                                             | `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>`                                                                                                       |
| DEADLINE only                                              | `DEADLINE: <2026-12-24 Thu>`                                              | `CLOSED: [2026-12-20 Sun 13:42] DEADLINE: <2026-12-24 Thu>`                                                                                                        |
| Both, SCHEDULED first                                      | `SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>`                  | `CLOSED: […] SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>`                                                                                               |
| Both, DEADLINE first                                       | `DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>`                  | `CLOSED: […] DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>` (existing order kept)                                                                         |
| Extra spaces between items                                 | `SCHEDULED: <…>   DEADLINE: <…>`                                          | `CLOSED: […] SCHEDULED: <…>   DEADLINE: <…>` (existing spacing kept, one space after the stamp)                                                                    |
| Indented planning line                                     | `**    TODO …\n   SCHEDULED: <2026-12-20 Sun>\n   body\n`                 | `**    DONE …\n   CLOSED: […] SCHEDULED: <2026-12-20 Sun>\n   body\n` (indent kept)                                                                                |
| Time of day, warning period, range                         | `<2026-12-20 Sun 09:00>`, `<… -2d>`, `<…>--<…>`                           | untouched, stamp first                                                                                                                                             |
| Stale CLOSED, open keyword                                 | `SCHEDULED: <2026-12-20 Sun> CLOSED: [2026-12-01 Tue 08:00]`              | `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>` (replaced, moved first)                                                                               |
| Blank line before SCHEDULED                                | `* TODO …\n\nSCHEDULED: <2026-12-20 Sun>\n`                               | `* DONE …\nCLOSED: […]\n\nSCHEDULED: <2026-12-20 Sun>\n` (not a planning line: a new line, not an edit of the existing one)                                        |
| `CLOSED:` inside the body text                             | `body CLOSED: [2026-12-19 Sat 08:00]`                                     | untouched                                                                                                                                                          |
| Keyword WAIT, IDEA, HOLD, PROJ, STRT                       | `* WAIT …`                                                                | `* DONE …` (every open keyword goes to DONE)                                                                                                                       |
| Priority and tags                                          | `* TODO [#A] Order seed potatoes :garden:errand:\nSCHEDULED: <…>\n`       | `* DONE [#A] Order seed potatoes<pad>:garden:errand:\nCLOSED: […] SCHEDULED: <…>\n` — `<pad>` is Emacs's own tag re-alignment, not written by this app (see below) |
| Undo (`org-todo` back to TODO)                             | the DONE result above                                                     | `* TODO …`, `CLOSED:` removed, SCHEDULED kept; a line that held only the stamp is removed entirely                                                                 |
| Repeating (`+1w`, `.+1d`, `++1m`, or LOOP with a repeater) | `SCHEDULED: <2026-12-20 Sun +1w>`                                         | keyword back to `TODO`, date shifted, a `LAST_REPEAT` drawer added, no `CLOSED:` — why completion is disabled for these in v1                                      |
| LOOP without a repeater                                    | `* LOOP …\nSCHEDULED: <2026-12-20 Sun>`                                   | an ordinary completion to DONE; the app still treats LOOP as repeating and disables it                                                                             |

What this settles, as prose: the stamp is `CLOSED: [YYYY-MM-DD Dow HH:MM]`
(inactive timestamp, 24-hour time, English day abbreviation set by the app
itself regardless of device locale, from the device clock at the tap). It is
the **first** item on the planning line. With **no existing planning line**
it becomes a **new, unindented line directly under the heading**, above any
property drawer — not an edit of another line. Completion turns **every
open keyword** (TODO, PROJ, LOOP, STRT, WAIT, HOLD, IDEA) to **DONE**;
existing planning items keep their order, spacing and indentation; a stale
`CLOSED:` is replaced and moved first. **Tags are never re-padded**: Emacs
re-aligns a heading's tags column on every state change, but
`note-editor`'s "SHALL NOT reformat text the user did not change" wins here,
so the app leaves tag spacing exactly as it found it (the conformance
comparison against the Emacs oracle normalises only that one whitespace
difference, nothing else).

## Limits of the first version

The spec ("Limits of the first version") is explicit that v1 does **not**:

- complete a **repeating** task (the date shift and `LAST_REPEAT` drawer
  Emacs would write are later work; the checkbox is disabled instead);
- queue a completion **offline** (no offline completion queue exists yet;
  completing is simply unavailable without a connection);
- show an overdue **count or badge** on the Tasks tab itself;
- show an Agenda glance block on **Today**;
- honour **warning periods** (`-Nu`/`--Nu`) or a task's **time of day** —
  both are parsed and kept, just not used for grouping or display;
- change a task's keyword to anything **other than DONE** (no demoting,
  no cycling through the keyword set from this screen);
- add or reschedule a task from this screen;
- special-case the `ARCHIVE` tag (an archived heading lists like any other).

## Screenshots

`docs/screenshots/tasks-tab/` holds the approved-mockup states (S01 to S14,
`decisions-v3.md` "States recaptured"), captured per task 8.2. Naming
follows the existing screenshot folders' pattern of `<state>-<width>-<theme>.png`:

```
S01-happy-390-light.png       S01-happy-390-dark.png
S01-happy-390-light-viewport.png   S01-happy-390-dark-viewport.png (plain viewport, not full-length)
S01-happy-320-light.png       S01-happy-320-dark.png
S01-happy-1280-light.png      S01-happy-1280-dark.png
S01-happy-390-sepia.png       S01-happy-390-modus-dark.png   (1 generated theme)
S01-happy-820-light.png       S01-happy-820-dark.png         (iPad)
S02-pinned-scrolled-390-light.png    S02-pinned-scrolled-390-dark.png
S02-pinned-scrolled-1280-light.png   S02-pinned-scrolled-1280-dark.png
S03-backlog-note-expanded-390-light.png   S03-backlog-note-expanded-390-dark.png
S03-backlog-note-expanded-1280-light.png  S03-backlog-note-expanded-1280-dark.png
S04-zero-tasks-390-light.png        S04-zero-tasks-390-dark.png
S04-zero-tasks-1280-light.png       S04-zero-tasks-1280-dark.png
S05-agenda-empty-390-light.png      S05-agenda-empty-390-dark.png
S05-agenda-empty-1280-light.png     S05-agenda-empty-1280-dark.png
S06-offline-390-light.png           S06-offline-390-dark.png
S07-read-only-390-light.png         S07-read-only-390-dark.png
S08-repeating-390-light.png         S08-repeating-390-dark.png
S09-undo-toast-390-light.png        S09-undo-toast-390-dark.png
S10-sync-conflict-390-light.png     S10-sync-conflict-390-dark.png
S11-tag-sheet-390-light.png         S11-tag-sheet-390-dark.png
S12-no-matches-390-light.png        S12-no-matches-390-dark.png
S13-find-recent-390-light.png       S13-find-recent-390-dark.png
S13-find-recent-1280-light.png      S13-find-recent-1280-dark.png
S14-backlog-collapsed-390-light.png S14-backlog-collapsed-390-dark.png
S14-backlog-collapsed-1280-light.png S14-backlog-collapsed-1280-dark.png
```

Pattern: `S<nn>-<short-state-slug>-<width>-<theme>.png`, matching the design
captures' own `S01-390-light.png`-style naming but with a short slug added
after the number, since S01 and S02 alone span several distinct states
(happy path, long-list/pinned, at four widths and up to six themes) that a
bare `S01-390-light.png` would not distinguish from each other.
`decisions-v3.md` ("States recaptured") says S01 to S05 and S14 are also
captured at 1280, so (deviating from an earlier draft of this list, written
before task 8.2 ran the script) **S03, S04 and S05 are captured at 1280 too**,
not just 390; S13 (Find's default list, unchanged content-wise from the
existing Find screenshots) is retaken here anyway, at 390 and 1280, so the
sidebar's own Recent list is visible in this folder too, not only in
`batch5/`. S06 to S12 stay 390 only, both themes, as the design specifies.

At 390, S01 is captured twice: `S01-happy-390-<theme>.png` is resized to the
page's full content height ("full length" in the design, for reviewing the
whole Agenda list in one image), and `S01-happy-390-<theme>-viewport.png` is
the plain, unresized 390x844 viewport — the design's own `S01-390-light.png`
framing, kept so the first screenful's whole-row count can be checked
against the design (6 whole rows visible above the tab bar at 390x844, both
light and dark, matching `mockup-v3-captures/S01-390-light.png`).

51 files plus this folder's own `README.md` (51 = 10 for S01-full + 2 for
S01-viewport + 4×5 for S02/S03/S04/S05/S14 + 2×7 for S06–S12 + 4 for S13),
generated by `apps/web/scripts/screenshots-tasks.ts` and published by
`npm run screenshots` (the `web-shell` CI job); AC8's manual device check
is separate and still owed.

S10's conflicted task ("Replace the drip irrigation tubing…") is the first
row of Overdue at this script's capture clock, matching the approved
`S10-390-light.png`: its "Not completed: this note changed on another
device." message with Review and Try again sit above the tab bar with
nothing covering them.

## Contrast

`npm run contrast` (`apps/web/src/styles/check-contrast.py` over
`tokens.css` and `themes.generated.css`) checks design tokens, not
components: every pair below is an existing strict-tier entry
(`TEXT_FG`/`TOAST_PAIRS` in the checker) that Tasks reuses as-is — no new
token or pair was needed, because the tab introduces no new colors. The
table is this run's own output (`npm run contrast`, 3 strict + 18 floor
themes, **0 failures**), not copied from the design note:

| Pair                                                                             | Light                            | Dark                             |
| -------------------------------------------------------------------------------- | -------------------------------- | -------------------------------- |
| Keyword TODO/WAIT/… (`--org-todo` on `--surface`)                                | 5.35                             | 7.37                             |
| DONE keyword (`--org-done` on `--surface`)                                       | 5.18                             | 6.62                             |
| Muted line 2 / counts / Backlog link / pinned headers (`--muted` on `--surface`) | 5.18                             | 6.62                             |
| Overdue date and wording (`--status-conflict` on `--surface`)                    | 5.59                             | 7.17                             |
| `[#A]` and "repeats +1w" (`--org-meta` on `--surface`)                           | 5.18                             | 6.62                             |
| "Show N more" (`--accent` on `--surface`)                                        | 5.90                             | 7.81                             |
| Undo on the toast (`--toast-accent` on `--toast-surface`)                        | 7.12                             | 6.45                             |
| Hover only, on `--sunken`: muted / overdue / keyword / org-meta / accent         | 4.62 / 4.98 / 4.77 / 4.62 / 5.26 | 5.59 / 6.07 / 6.23 / 5.59 / 6.61 |

All clear the strict 4.5:1 minimum (`--org-meta` floors at 3:1 as UI chrome
but comfortably clears 4.5:1 here too). The tightest is the hover row
(muted and `--org-meta` on `--sunken` in Light, 4.62), which only occurs on
a hovered row. See `docs/themes.md` for how the two contrast tiers work and
how to run the checker.
