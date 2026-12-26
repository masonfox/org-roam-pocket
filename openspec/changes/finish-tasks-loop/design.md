## Context

See `proposal.md`, "Why". v1 writes one thing: `completionEdit` in `packages/org/src/tasks.ts` swaps the keyword and puts `CLOSED:` first on the planning line, then saves the note through the normal save (`add-tasks-tab` design D4). Appending to the journal already exists (`POST /api/journal`, with an offline queue).

Every byte rule in the specs comes from running the repository's oracle image (`conformance/sidecar`, Org 9.8.13 at the pinned commit, Emacs 30.1), with `libfaketime` fixing the clock at Sun 2026-12-20 13:42 UTC.

## Goals / Non-Goals

**Goals:**

- Writes that match Emacs byte for byte, or no write at all with a stated reason.
- The write layer proved by conformance before any UI calls it.
- Reschedule and repeat completion shippable without add, badge or the Today block.

**Non-Goals:**

- Offline completion or reschedule (separate offline-edit work).
- Warning periods, time-of-day display or editing, hour repeaters, other keyword changes, reopening closed tasks, priority editing.
- Reading the user's Emacs configuration. The app assumes the settings in D1.
- `COMMENT` headings: listed and completed as in v1, although Emacs' agenda skips them.

## Decisions

### D1. The Emacs behaviour being copied

| Setting | Value used | Source |
| --- | --- | --- |
| TODO keywords | Doom's three sequences | `sidecar.el`, Doom `lang/org` |
| `org-log-done` | `time` | v1's accepted premise. **Not** set by Doom or by the maintainer's public config, so Org's default there is nil (Open Question 1) |
| `org-log-repeat` | `time` | Org's default; neither Doom nor the config changes it |
| `org-log-into-drawer`, `org-log-reschedule`, `org-log-redeadline` | nil | Org's defaults |
| `org-adapt-indentation` | nil | Org's default |
| `org-enforce-todo-dependencies` | t | Doom `lang/org` |
| `org-tags-column` | 0 (Doom); the app never re-aligns tags | existing normalisation |

The v1 notes recorded a repeat completion as adding only `LAST_REPEAT`. Org also adds `- State "DONE"       from "TODO"       [stamp]`. It writes that line from `post-command-hook`, which batch Emacs never runs, so a batch oracle that does not run the hook misses it. The oracle must run it.

### D2. Refuse rather than guess

The app writes only where its result is proved equal to Org's. Everywhere else the control is disabled with a reason ("Complete it in Emacs.", "Change it in Emacs."). The full list is in `tasks`: "Open subtasks block completion", "Logging overrides refuse writes" and "Repeaters the app will not move". The alternative, honouring every `#+STARTUP:` and property override, multiplies the conformance matrix for cases a phone user rarely has.

One override is honoured because it is cheap and local: the heading's own `REPEAT_TO_STATE`.

Two deliberate differences in what gets written. Tag spacing is never touched, although Org re-aligns a heading's tags on every state change (the v1 rule, unchanged, and the one normalisation in conformance). Choosing the date a task already has writes nothing (Org would rewrite the line and move that item to the front).

### D3. Where the logic lives

Pure functions in `packages/org`, beside `completionEdit`, each taking the note text and a section and returning the new text or a refusal reason:

- `repeatEdit` (chosen by completion when the entry has a planning-line repeater);
- `rescheduleEdit(text, section, 'SCHEDULED' | 'DEADLINE', date | null)`;
- `addTaskBody(kind, date)` for the journal append;
- `writeBlock(text, section)` giving the refusal reason, also run at extraction so rows can show it.

The client splices and saves through the existing note save, as completion does. No new write route. Undo is the v1 inverse edit: the section's previous bytes, refused if the section changed.

Date arithmetic is on calendar fields, never on epoch milliseconds, so the device's time zone and DST cannot move a date. "Today" and the log stamps come from the device clock at the tap.

### D4. Org behaviours that must be copied, not tidied

Seen in the oracle and easy to get wrong:

- Changing or adding a planning item moves it to the **front** of the planning line.
- Clearing an item is a different Org code path from setting it and can leave trailing spaces where the items were separated by more than one.
- Rescheduling keeps the repeater, warning or delay period, time and time range; it drops a date range's end; it removes `CLOSED:`.
- A repeat shift adds months and years by calendar overflow (31 Jan `+1m` gives 3 Mar); `++` steps repeatedly, so the drift accumulates (31 Oct `++1m` on 20 Dec gives 1 Jan).
- A repeat removes a SCHEDULED that has no repeater and keeps a DEADLINE that has none.
- A repeat drops a `--Nd` warning (`++1w --2d` comes back `++1w`); `-Nd` is kept.
- The new keyword is `TODO` (the first of the sequence), not the previous one.
- The log line goes after planning, the property drawer and any blank lines, above older log lines, and takes the planning line's indentation.

The last case in that list and the final line break are the fragile parts. Org inserts no final newline when the log line lands at end of file; a normal save adds one (`require-final-newline`). The oracle modes therefore restore a final newline when the input had one.

### D5. Conformance

New oracle entry points in `sidecar.el` read a manifest (`fixtures/tasks/notes/<set>/cases.json`: file, operation, arguments) and run the operation with D1's settings, under `faketime`, with `post-command-hook` run after each operation. The image adds the `faketime` package: overriding `current-time` in Lisp (what `sidecar-complete` does) does not move `org-today`, which `.+` and `++` depend on. Pins do not change. Cases are listed in `ci-pipeline` and `tasks.md`.

### D6. Adding a task

The journal append the app already has (`journal-today`, "Add a topic"), with the heading `TODO <title>` and, when a date is chosen, the planning line as the body's first line. That gives the file creation, blank-line rules, offline queue and idempotent replay for free. Alternative: an inbox file (Doom's `todo.org` capture). Rejected for now: the Doom template writes a `[ ]` checkbox heading, which is not a task here, and a new target file is one more product decision (Open Question 4).

### D7. Badge and Today block

Both read the task list the app already fetches and caches; no API change beyond the new fields. The badge needs that list outside the lazy Tasks chunk, so the query and a small count function move to the shell. The entry chunk has a tight budget: the badge slice measures it and adds a bundle allowance file.

## Risks / Trade-offs

- [The maintainer's Emacs settings differ from D1] → Open Question 1 is answered before slice 1 merges; settings are constants in one place.
- [A refusal rule is too broad and blocks ordinary tasks] → each reason has a test and a fixture; reasons are shown, so a false refusal is visible.
- [Repeat arithmetic drifts from Org on a date nobody listed] → besides the fixtures, the conformance run adds a generated sweep: every `+`, `++`, `.+` with `d`, `w`, `m`, `y` over start dates that include month ends and 29 February.
- [Two devices complete the same repeating task] → the heading-line and text checks plus the three-way merge already treat overlapping lines as a conflict; the second write never silently shifts twice.
- [A repeat completion leaves the row where it was, so it looks like nothing happened] → the toast names the new date.

## Migration Plan

No stored data changes. The oracle image is rebuilt in CI. Each slice is its own PR and can be reverted alone; a revert leaves notes valid Org.

## Open Questions

For Mason. The specs are written to the recommended answer.

1. **What does your Emacs log?** Run `M-: (list org-log-done org-log-repeat org-log-into-drawer org-enforce-todo-dependencies)`. Recommend: the app keeps stamping `CLOSED:` (the Done list is ordered by it); if `org-log-done` is nil, add `(setq org-log-done 'time)` to your config so both agree. Recommend keeping the repeat log line in the body (Org's default) rather than a drawer.
2. **LOOP with no repeater** completes to DONE, as in Emacs? Recommend: yes.
3. **Block completing a task with open subtasks**, as Emacs does? Recommend: yes.
4. **Where does a new task go?** Recommend: end of today's journal, keyword `TODO`, even when the date is in the future.
5. **What does the badge count?** Recommend: overdue only, not today's.
6. **Hide `ARCHIVE` tasks everywhere?** Recommend: yes.
7. **Reschedule keeps an existing time of day** and offers no time editing? Recommend: yes.
8. **Today block contents:** overdue and today, not the next 7 days? Recommend: yes; placement is decided in the mockup round.
