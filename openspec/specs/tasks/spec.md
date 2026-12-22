# tasks Specification

## Purpose

Defines the Tasks area: a list of org TODO headings across all notes, split into an Agenda of dated work and a Backlog of everything else, with one-tap completion that writes what Emacs would write. It is the phone's way to act on tasks and the desktop's second entry point to them.

## Requirements

### Requirement: Tasks area and view switch
The system SHALL provide a Tasks area at `#/tasks`: a phone tab (the fourth, between New and Settings) and a sidebar entry at 1024px and above. The screen SHALL show the shell's eyebrow "Tasks" and no header sentence, then a segmented control (the app's own `SegmentedControl`) with Agenda and Backlog, Agenda selected by default, then the filter chips (see "Filters"), then the view's groups. The view, the filters, the expanded notes and "Show N more" SHALL last only while the user stays on Tasks: leaving the screen resets them, so every visit opens on Agenda.

#### Scenario: Open Tasks
- **WHEN** the user taps Tasks or opens `#/tasks`
- **THEN** the screen opens on Agenda with the Tasks tab marked current, the eyebrow reads "Tasks", and there is no sentence summarising counts above the groups

#### Scenario: Switch view
- **WHEN** the user selects Backlog
- **THEN** the Backlog groups replace the Agenda groups, and the chips and their counts describe the Backlog

#### Scenario: Zero tasks anywhere has no switch
- **WHEN** no note holds any task (open or closed)
- **THEN** the segmented control and the chips are not shown, only the empty state of "Empty states"

### Requirement: What counts as a task
The system SHALL treat as a task every heading, in any indexed note including journal notes, whose TODO keyword is one of TODO, PROJ, LOOP, STRT, WAIT, HOLD or IDEA (open) or DONE or KILL (closed). Open tasks SHALL be listed in Agenda and Backlog. Closed tasks SHALL be hidden from both and reachable only through the Done chip. A heading with any other keyword (OKAY, YES, NO, or a checkbox keyword such as `[ ]`) SHALL NOT be a task. A note is an indexed note when it has a file-level node (`note-index`); tasks in a file without one are not listed. A `* ` line inside a source, example or other block is not a heading and not a task when it is indented or comma-escaped (`,* TODO`), as Org itself reads it; a star at column 0 is a heading to Org even between a block's markers (Org looks for the block's closer only up to the next heading), so it is a heading and a task here too (the oracle agrees: `fixtures/tasks/notes/extraction/blocks.org`).

#### Scenario: Every open keyword is listed
- **WHEN** a note has headings starting `TODO`, `PROJ`, `LOOP`, `STRT`, `WAIT`, `HOLD` and `IDEA`
- **THEN** all seven appear as tasks (in Agenda when dated, else in Backlog)

#### Scenario: Closed tasks are hidden
- **WHEN** a note has `* DONE Sample task` and `* KILL Sample task two`
- **THEN** neither appears in Agenda or Backlog, and both are counted by the Done chip

#### Scenario: Journal notes count
- **WHEN** a journal day note has `** TODO Call the supplier`
- **THEN** it is listed, and its row carries the journal type label on its second line

#### Scenario: Other keywords are not tasks
- **WHEN** a heading starts `OKAY`, `YES`, `NO` or `[ ]`
- **THEN** it is not listed anywhere

#### Scenario: A heading inside a block
- **WHEN** a source block contains the lines `,* TODO Escaped` and `  * TODO Indented`
- **THEN** no task is listed for either

#### Scenario: A star at column 0 inside a block
- **WHEN** a source block contains the line `* TODO Org reads a heading here` at column 0
- **THEN** it is a heading and a task, exactly as Org reads it

### Requirement: Task dates and the date a task is grouped by
The system SHALL read a task's SCHEDULED and DEADLINE dates from the planning line directly under its heading. A task with both SHALL be grouped, ordered and shown by the earlier of the two; when they are the same day the DEADLINE SHALL be the one shown. The time of day, the day name, a warning period (`-2d`) and the end of a date range SHALL NOT affect the date (a range counts by its start). "Today" and the day offsets SHALL come from the device's local date. A task is **repeating** when either date carries a repeater (`+1w`, `.+1d`, `++1m`) or its keyword is LOOP.

#### Scenario: Earlier of two dates
- **WHEN** a task has `SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>` and today is 2026-12-20
- **THEN** it is in Today, and its second line shows the scheduled date only

#### Scenario: Same day
- **WHEN** SCHEDULED and DEADLINE are the same day
- **THEN** the second line reads as a deadline ("Due")

#### Scenario: Warning period and time of day are ignored
- **WHEN** a task has `DEADLINE: <2026-12-24 Thu 09:00 -2d>`
- **THEN** it sits under 2026-12-24 and not under any earlier day

#### Scenario: Repeaters and LOOP
- **WHEN** a task has `SCHEDULED: <2026-12-20 Sun +1w>`, or the keyword LOOP with no repeater
- **THEN** it is repeating

### Requirement: Agenda view
The system SHALL show in Agenda only dated open tasks, in three groups, each headed by its name and its count and all expanded: **Overdue** (date before today), **Today** and **Next 7 days** (1 to 7 days after today). Within a group tasks SHALL be ordered by date ascending, then by note and heading order. An empty group SHALL NOT be shown. At the foot, when Backlog is not empty, a quiet one-line link SHALL read "Backlog · N later · M undated" (a part that is zero is left out; "Backlog · N later" when none are undated) and SHALL switch to Backlog.

#### Scenario: Groups by date
- **WHEN** today is 2026-12-20 and dated tasks fall on 2026-12-17, 2026-12-20, 2026-12-24 and 2027-01-15
- **THEN** Agenda shows Overdue (1), Today (1) and Next 7 days (1), and the January task is in Backlog under Later

#### Scenario: Link to Backlog
- **WHEN** Backlog holds 5 later tasks and 18 undated tasks
- **THEN** the foot of Agenda reads "Backlog · 5 later · 18 undated" and tapping it selects Backlog

#### Scenario: Link wording drops a zero part
- **WHEN** Backlog holds 2 later tasks and no undated task
- **THEN** the link reads "Backlog · 2 later"

#### Scenario: Agenda stays short as the backlog grows
- **WHEN** undated and later tasks are added
- **THEN** the Agenda's groups and length are unchanged; only the link's numbers change

### Requirement: Backlog view
The system SHALL show in Backlog first **Later** (dated more than 7 days after today, ordered like an Agenda group), then the undated open tasks **grouped by source note, each note collapsed** and headed by the note's title and its count of open undated tasks. Notes SHALL be ordered by that count, highest first, then by title. Expanding a note SHALL list its tasks, indented under it; inside an expanded note the second line of a row SHALL be the task's heading path (its ancestor headings, outermost first, joined with " › ", in full and wrapping as needed, never shortened with "…"), and a top-level heading has no second line. Which notes are expanded is not remembered once the user leaves Tasks.

#### Scenario: Notes with most tasks first
- **WHEN** note "Raised bed layout" has 6 undated tasks and note "Seed list" has 2
- **THEN** "Raised bed layout" is listed first, both collapsed, each showing its count

#### Scenario: Expand a note
- **WHEN** the user expands "Raised bed layout"
- **THEN** its tasks are listed under it, a task under `** North bed` shows `North bed` on its second line, and a task directly under the file shows no second line

#### Scenario: Expanded state is not remembered
- **WHEN** the user leaves Tasks and returns
- **THEN** every note is collapsed again

### Requirement: Two-line task rows
The system SHALL show each task as two lines. Line 1 SHALL be a checkbox (a 44px by 44px target around a 20px box), the TODO keyword in the app's own `TodoKeyword` style (all open keywords one colour, DONE in the done colour), and the title, which wraps. Line 2 SHALL be, in this order and only the parts that exist: the priority cookie as `[#A]`, the source note's title (with the journal type label for a journal note), and the date. The date SHALL read the kind (`Due` for a deadline, `Sched` for a schedule), the short date and the relative wording in one phrase, such as `Due Dec 15 · 5 days overdue`, `Sched today`, `Due Dec 24 · in 4 days`. Tags SHALL NOT be shown on rows. Rows SHALL be separated by the app's list hairline. Tapping a row outside the checkbox SHALL open the note at the task's heading (`#/note/<id>?h=<ordinal>`).

#### Scenario: Row anatomy
- **WHEN** an overdue task `TODO [#A] Seed starting indoors` with a deadline of Dec 15 is shown on Dec 20 in note "Raised bed layout"
- **THEN** line 1 is the checkbox, `TODO`, `Seed starting indoors`, and line 2 is `[#A] Raised bed layout · Due Dec 15 · 5 days overdue`

#### Scenario: Keyword column keeps one edge
- **WHEN** a title wraps to two lines
- **THEN** the wrapped line's left edge equals the first title line's left edge, and line 2's left edge equals the keyword's left edge, each within 1px

#### Scenario: Tags are not on rows
- **WHEN** a task is tagged `:garden:` and a tag filter is active
- **THEN** the row still shows no tag chip

#### Scenario: Only the checkbox completes
- **WHEN** the user taps the keyword or the title
- **THEN** the note opens at the heading and nothing is completed

#### Scenario: Open at the heading
- **WHEN** the user taps a task that is the fourth heading of its note (ordinal 3)
- **THEN** the app opens `#/note/<id>?h=3`

### Requirement: Date colours and weight
The system SHALL show the date and relative wording of an overdue task in the overdue colour (`--status-conflict`) and every other date in the muted colour; no list text SHALL use the `--org-date` colour. A task due or scheduled today SHALL show its date phrase in a heavier font weight, not in the overdue colour. The date phrase SHALL never break at its " · " separators: when it does not fit on the line it moves to the next line as a whole. A completed (lingering) row SHALL keep its date and drop the relative wording.

#### Scenario: Overdue colour only for overdue
- **WHEN** one task is 3 days overdue and another is in 4 days
- **THEN** the first date and its wording use the overdue colour and the second is muted

#### Scenario: Due today is heavier
- **WHEN** a task is due today
- **THEN** its date phrase has a heavier weight than a muted future date and is not in the overdue colour

#### Scenario: No dangling separator
- **WHEN** line 2 is too long for 390px
- **THEN** the date phrase starts on a new line as a whole and no " · " is left at the end of the line above or the start of the line below

#### Scenario: Completed row
- **WHEN** a row has just been completed and is lingering
- **THEN** it shows its date (for example `Due Dec 17`) with no "days overdue" wording

### Requirement: Long groups
The system SHALL show at most 5 rows of a group, then a "Show N more" action that shows the rest and becomes "Show fewer". A group of exactly 6 rows SHALL show all 6. Backlog's notes list SHALL be capped the same way, "Show N more notes". Group headers SHALL stay pinned at the top of the scrolling area while their group is on screen, be opaque, sit below the desktop header at 1280px, and release when their group ends. The expanded state of "Show N more" is not remembered once the user leaves Tasks.

#### Scenario: Cap at five
- **WHEN** a group has 9 tasks
- **THEN** 5 rows and "Show 4 more" are shown, and activating it shows all 9 and "Show fewer"

#### Scenario: One over the cap shows all
- **WHEN** a group has 6 tasks
- **THEN** all 6 are shown and there is no "Show more"

#### Scenario: Pinned headers
- **WHEN** the user scrolls an Agenda longer than the screen
- **THEN** the header of the group in view stays at the top, replaced by the next group's header as that group reaches it

### Requirement: Filters
The system SHALL show, above the groups, a row of chips that narrows the current view only: a **Tags** chip first (opening the app's `Sheet` with every tag in the view and its count; tags picked combine with AND and appear as removable chips at the front of the row), then **All** and one chip per keyword present in the current view, each with its count in that view, then a **Done** chip last. Keyword chips SHALL appear only for keywords present in the view. Tag matching SHALL use inherited tags (file-level tags and ancestor headings' tags, `crypt` excluded). When nothing matches, the view SHALL show "No tasks match these filters" with "Try another keyword or tag." The chip row SHALL scroll sideways on phones as Find's type chips do.

#### Scenario: Keyword chip counts follow the view
- **WHEN** Agenda has 3 TODO and 1 WAIT, and Backlog has 2 IDEA
- **THEN** Agenda's chips are All 4, TODO 3, WAIT 1, Done n; Backlog's are All 2, IDEA 2, Done n

#### Scenario: Inherited tag
- **WHEN** a note is tagged `:garden:` at file level and a task sits under a parent heading tagged `:errand:`
- **THEN** that task matches both the `garden` and the `errand` filters

#### Scenario: Two tags combine with AND
- **WHEN** the user picks tags `garden` and `errand`
- **THEN** only tasks carrying both are listed, and each picked tag is a removable chip at the front of the row

#### Scenario: Nothing matches
- **WHEN** the filters leave no task
- **THEN** the empty state "No tasks match these filters" with "Try another keyword or tag." is shown in place of the groups

### Requirement: Done list
The system SHALL, when the Done chip is selected, replace the groups with one flat list of the closed tasks (DONE and KILL), newest first by their `CLOSED:` stamp (those without a stamp after them, in note and heading order), at most the 50 most recent, with each row's date being its closed date. The Done chip's count SHALL be the number of closed tasks in the notes.

#### Scenario: Done list order
- **WHEN** three closed tasks have CLOSED stamps of Dec 18, Dec 20 and Dec 19
- **THEN** the Done list shows Dec 20, Dec 19, Dec 18

#### Scenario: Cap
- **WHEN** 80 closed tasks exist
- **THEN** the Done chip counts 80 and the list shows the 50 most recent

#### Scenario: Closed rows are checked
- **WHEN** the Done list shows a DONE or KILL task
- **THEN** its checkbox renders checked (`aria-pressed="true"`, accessible name "Done: <title>"), its title is struck through, and pressing the checkbox changes nothing (reopening a task is not in this version)

### Requirement: Empty states
The system SHALL use the shared empty-state component, with a plain sentence and the next useful action, for: **no tasks at all** ("No tasks yet", then "Start a heading with TODO in any note and it shows up here after the next sync, like `* TODO Order seed potatoes`."); **Agenda empty but Backlog not** ("Nothing due", "Nothing overdue, today or in the next 7 days. N in Backlog.", and an "Open Backlog" action; no chips); **Backlog empty** ("Backlog is empty", "Tasks without a date, or dated more than 7 days ahead, show up here."). The list SHALL start from nothing: with one task the screen is whole and not padded.

#### Scenario: Brand-new user
- **WHEN** no note has any task
- **THEN** the screen shows "No tasks yet" and the TODO hint, with no segmented control and no chips

#### Scenario: Nothing due
- **WHEN** no task is overdue, due today or due within 7 days and 8 tasks are in Backlog
- **THEN** Agenda shows "Nothing due", "Nothing overdue, today or in the next 7 days. 8 in Backlog.", an "Open Backlog" button and no chips

#### Scenario: Open Backlog
- **WHEN** the user activates "Open Backlog"
- **THEN** Backlog is selected

#### Scenario: First task appears
- **WHEN** the first task is added in Emacs and the app syncs
- **THEN** the segmented control and chips appear and the task is listed

### Requirement: Complete a task
The system SHALL complete a task when the user taps its checkbox, by one atomic edit of the note: the keyword becomes DONE and a `CLOSED:` stamp is written, exactly as in "Completion writes what Emacs writes". Every open keyword (including IDEA and HOLD) SHALL complete to DONE. The save SHALL be the note save (`sync-and-conflict` "A task completion is a note save"), sent for the text the task was read from, and SHALL be refused, writing nothing, when the heading is no longer at the same ordinal with the same heading line. The row SHALL stay in place for 4 seconds, struck through with the DONE keyword, and then leave; the group's and chips' counts SHALL drop at once. The edit SHALL NOT open a draft, an editor or any other screen.

#### Scenario: Tap the checkbox
- **WHEN** the user taps the checkbox of `* TODO Order seed potatoes`
- **THEN** one commit changes only that heading's keyword and planning line, the row shows `DONE` struck through for 4 seconds then leaves, and the counts drop immediately

#### Scenario: IDEA completes to DONE
- **WHEN** the user taps the checkbox of `* IDEA Try a new bed`
- **THEN** the heading becomes `* DONE Try a new bed` with a `CLOSED:` stamp

#### Scenario: The heading moved
- **WHEN** the note changed elsewhere so the heading at that ordinal is a different line
- **THEN** nothing is written, the row shows "This task changed. Refresh and try again.", and the list reloads

#### Scenario: One commit
- **WHEN** a completion is saved
- **THEN** exactly one commit is made, with the message `#pocket: UPDATE <file> - <time>`

### Requirement: Completion writes what Emacs writes
The system SHALL write a completion as Doom Emacs does with `org-log-done 'time` and no state log: the heading's keyword is replaced by `DONE`; a `CLOSED: [YYYY-MM-DD Dow HH:MM]` stamp (an inactive timestamp, English day abbreviation, the device's local time at the tap, 24-hour) is the **first item of the planning line** directly under the heading, before SCHEDULED and DEADLINE, which keep their text, order and the whitespace between them; when the heading has no planning line, a planning line holding only the stamp is inserted directly under the heading, before any property drawer, with no indentation (Org's `org-adapt-indentation` default, which the oracle runs with); an existing `CLOSED:` item is replaced and moved first. Every other byte of the file, the line endings and a missing final newline included, SHALL be unchanged; in particular tags are not re-aligned and a body or drawer is not touched. The stamp SHALL use the file's own line ending.

#### Scenario: No planning line, property drawer follows
- **WHEN** `* TODO Order seed potatoes\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n` is completed at 2026-12-20 13:42
- **THEN** the text becomes `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42]\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n`

#### Scenario: Scheduled only
- **WHEN** `* TODO Order seed potatoes\nSCHEDULED: <2026-12-20 Sun>\nbody\n` is completed at 2026-12-20 13:42
- **THEN** the text becomes `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n`

#### Scenario: Scheduled and deadline
- **WHEN** the planning line is `SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>`
- **THEN** it becomes `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>`, and a planning line written `DEADLINE: … SCHEDULED: …` keeps that order after the stamp

#### Scenario: Indented body
- **WHEN** `** TODO Order seed potatoes\n   SCHEDULED: <2026-12-20 Sun>\n` is completed
- **THEN** the planning line keeps its three-space indentation with the stamp first

#### Scenario: Stale stamp
- **WHEN** an open task's planning line already holds `CLOSED: [2026-12-01 Tue 08:00]`
- **THEN** the stamp is replaced by the new one, first on the line

#### Scenario: Tags and priority untouched
- **WHEN** `* TODO [#A] Order seed potatoes :garden:errand:\n` is completed
- **THEN** only the keyword changes on the heading line, `[#A]`, the title, the spacing and the tags keep their bytes

#### Scenario: A SCHEDULED line after a blank line
- **WHEN** a blank line sits between the heading and a `SCHEDULED:` line
- **THEN** that line is not the planning line: the stamp goes on a new line directly under the heading and the later line is untouched

#### Scenario: Carriage returns and final newline
- **WHEN** the file uses CRLF line endings, or the completed heading is the last line with no final newline
- **THEN** the inserted line uses CRLF, respectively no final newline is added

#### Scenario: Other planning shapes
- **WHEN** `* TODO Order seed potatoes\nbody\n` (no planning line, no drawer), `DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>` (deadline written first), `SCHEDULED: <2026-12-20 Sun>   DEADLINE: <2026-12-24 Thu>` (three spaces) and a body line `body CLOSED: [2026-12-19 Sat 08:00]` are each completed at 2026-12-20 13:42
- **THEN** the results are, in order, `* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42]\nbody\n`; `CLOSED: [2026-12-20 Sun 13:42] DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>`; `CLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>   DEADLINE: <2026-12-24 Thu>`; and the body line unchanged under a new `CLOSED: [2026-12-20 Sun 13:42]` line

#### Scenario: Emacs agrees
- **WHEN** the conformance fixture cases (design.md D3) are completed by the app and by Emacs at the same instant
- **THEN** both give the same bytes apart from the documented tag padding

### Requirement: Undo names the task
The system SHALL, on completion, show the app's toast with the task's name and an Undo action: "Marked DONE: <title>", the title truncated to fit one line. The toast SHALL last as long as the app's other toasts (4 seconds). Undo SHALL write the inverse edit as a new note save: the keyword the task had before, the `CLOSED:` stamp the completion added removed, and the planning line removed when the completion created it. Undo SHALL be refused, writing nothing, when the section no longer holds the bytes the completion wrote.

#### Scenario: Undo restores the task
- **WHEN** the user completes `* WAIT Order seed potatoes` and taps Undo
- **THEN** the heading is `* WAIT Order seed potatoes` again, with the stamp gone, the row returns to its place, and the counts rise

#### Scenario: Names the task
- **WHEN** a task titled "Order seed potatoes" is completed
- **THEN** the toast reads "Marked DONE: Order seed potatoes" with Undo

#### Scenario: Planning line created by the completion
- **WHEN** a task with no planning line is completed and then undone
- **THEN** the note's bytes equal the bytes before the completion

#### Scenario: Changed meanwhile
- **WHEN** the section changed after the completion and the user taps Undo
- **THEN** nothing is written and the toast says "Couldn't undo: this task changed."

### Requirement: Completion is disabled, not hidden, when it cannot be saved
The system SHALL keep the checkbox visible but dimmed to 50%, with `aria-disabled` (still focusable), and SHALL NOT write, when the task is **repeating** (dashed 2px box, a "repeats +1w" chip showing the repeater, or "repeats" for LOOP without one), the device is **offline** (no queue in v1), or **writes are disabled** (read-only mode). Tapping a disabled checkbox SHALL say why: repeating, "Repeating task. Complete it in Emacs." inline under the row; offline, "Completing needs a connection."; read-only, the server's own message ("The server needs attention, so saving is paused. You can still read your notes." in the shell's blocked-checkout banner, and "Saving is paused, so tasks can't be completed." at the tap). The list SHALL stay readable from the device's cache offline, under a muted line in the style of Find's "From cache" line, reading "Offline. From cache, updated <relative time>. Completing needs a connection." The sync status SHALL NOT change to a new Offline state.

#### Scenario: Repeating task
- **WHEN** the user taps the checkbox of `* TODO Water the beds` with `SCHEDULED: <2026-12-20 Sun +1w>`
- **THEN** nothing is written and "Repeating task. Complete it in Emacs." appears under the row, and its box is dashed with the "repeats +1w" chip

#### Scenario: LOOP
- **WHEN** the user taps the checkbox of a LOOP task
- **THEN** it behaves as a repeating task

#### Scenario: Offline
- **WHEN** the device is offline and the user taps a checkbox
- **THEN** nothing is written and "Completing needs a connection." is shown, and no completion is queued

#### Scenario: Read-only mode
- **WHEN** writes are disabled by the server and the user taps a checkbox
- **THEN** nothing is written, "Saving is paused, so tasks can't be completed." is shown, and the shell's existing paused-saving banner is visible

#### Scenario: Reading offline
- **WHEN** the device is offline
- **THEN** Agenda and Backlog list the tasks cached at the last sync under the offline line, and rows open their notes from the cache

### Requirement: A conflict stays in the row
The system SHALL, when a completion cannot be saved because the note changed elsewhere in a way that overlaps, leave the task open and show in its row, with no modal, "Not completed: this note changed on another device." with two actions, **Review** (opens the existing conflict view for that note) and **Try again** (reads the note afresh and repeats the completion). The sync status SHALL show Conflict, as `sync-and-conflict` defines.

#### Scenario: Overlapping change
- **WHEN** the section changed in Emacs after the app loaded it and the user taps the checkbox
- **THEN** the row stays an open task, shows the sentence, Review and Try again, and the status shows Conflict

#### Scenario: Review
- **WHEN** the user taps Review
- **THEN** the conflict view for that note opens

#### Scenario: Try again after the conflict is resolved
- **WHEN** the conflict was resolved and the user taps Try again
- **THEN** the completion is made against the note's current text and the row completes

### Requirement: Tasks screen accessibility and layout
The system SHALL keep every Tasks control at least 44px by 44px on phones, give each checkbox the accessible name "Mark done: <title>" (or "Not available: <title>" with the reason as its description when disabled), announce a completion politely once ("Marked DONE: <title>"), keep text at AA contrast in every theme, and lay out without clipping or sideways scroll at 320px, 390px, 820px and 1280px, with 200% text.

#### Scenario: Targets at 390
- **WHEN** Agenda is shown at 390px
- **THEN** every checkbox, chip, row and action is at least 44px by 44px

#### Scenario: 320px
- **WHEN** Agenda is shown at 320px
- **THEN** rows wrap their lines whole, no text is clipped and the page does not scroll sideways

#### Scenario: Completion announced
- **WHEN** a task is completed
- **THEN** assistive technology announces "Marked DONE: <title>" once

### Requirement: Limits of the first version
The system SHALL NOT, in this version: complete repeating tasks (the date shift and `LAST_REPEAT` of Emacs are later work), queue completions offline, show an overdue count or badge on the tab, honour warning periods or time of day, edit a task's keyword other than to DONE, add or reschedule tasks, show an Agenda block on Today, or special-case the `ARCHIVE` tag.

#### Scenario: No badge
- **WHEN** tasks are overdue
- **THEN** the Tasks tab shows no count or badge

#### Scenario: No Today block
- **WHEN** Today is shown with overdue tasks
- **THEN** Today shows no task list
