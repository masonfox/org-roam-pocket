## ADDED Requirements

### Requirement: Which headings are tasks
The system SHALL treat as a task every heading, in any indexed note (journal notes included), whose keyword is TODO, PROJ, LOOP, STRT, WAIT, HOLD or IDEA (open) or DONE or KILL (closed), unless archived. Open tasks SHALL be listed in Agenda and Backlog; closed ones only under the Done chip. Other keywords (OKAY, YES, NO, checkbox keywords) SHALL NOT be tasks, nor SHALL a file without a file-level node be read.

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

### Requirement: Headings inside blocks
The system SHALL read headings as Org does: a `* ` line that is indented or comma-escaped inside a source, example or other block is not a heading, while a star at column 0 is a heading even between a block's markers, and so is a task when its keyword says so.

#### Scenario: A heading inside a block
- **WHEN** a source block contains the lines `,* TODO Escaped` and `  * TODO Indented`
- **THEN** no task is listed for either

#### Scenario: A star at column 0 inside a block
- **WHEN** a source block contains the line `* TODO Org reads a heading here` at column 0
- **THEN** it is a heading and a task, exactly as Org reads it

### Requirement: Archived tasks are left out
The system SHALL leave a heading that carries the `ARCHIVE` tag, its own or inherited (file tags included), out of Agenda, Backlog, the Done list, every count, the badge and the Today block.

#### Scenario: Archived subtree
- **WHEN** `* Old beds :ARCHIVE:` has `** TODO Order seed potatoes` under it
- **THEN** that task is in no list and no count, and the note still shows it

### Requirement: Task dates and grouping date
The system SHALL read SCHEDULED and DEADLINE from the planning line directly under the heading and group, order and show a task by the earlier (the DEADLINE when both are the same day). Time of day, day name, warning period and a range's end SHALL NOT affect the date. "Today" SHALL be the device's local date. A task is repeating only when SCHEDULED or DEADLINE carries a repeater; the keyword LOOP alone is not repeating.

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
- **WHEN** one task has `SCHEDULED: <2026-12-20 Sun +1w>` and another has the keyword LOOP with no repeater
- **THEN** the first is repeating and the second is not

### Requirement: Completing from the checkbox
The system SHALL complete a task when its checkbox is tapped, as one atomic note save for the text the task was read from, with no draft or editor. A task without a repeater becomes DONE ("Completion writes what Emacs writes"); one with a repeater follows "Repeat completion moves the task on". The save SHALL be refused, writing nothing, when the heading is no longer at the same ordinal with the same line.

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

### Requirement: A completed row leaves or moves
The system SHALL drop the group's and chips' counts at once on completion. A row completed to DONE SHALL stay for 4 seconds, struck through, and then leave. A repeat completion SHALL NOT strike the row through: the task stays open and moves to the group of its new date, or leaves Agenda.

#### Scenario: Repeating row moves
- **WHEN** the user taps the checkbox of an overdue weekly task whose next date is in 6 days
- **THEN** it moves to Next 7 days still open, the Overdue count drops, and the toast names the new date

### Requirement: Open subtasks block completion
The system SHALL refuse to complete a task, one-off or repeating, when Org's `org-enforce-todo-dependencies` would: a descendant has a not-done keyword, or `:ORDERED:` puts a not-done sibling ahead of it or of a not-done ancestor. `:NOBLOCKING:` on the heading lifts this; list checkboxes never block. The row SHALL say "Finish its subtasks first.".

#### Scenario: Open subtask
- **WHEN** the user taps the checkbox of `* TODO Parent` which has `** TODO Child`
- **THEN** nothing is written and the row says "Finish its subtasks first."

#### Scenario: Closed subtasks do not block
- **WHEN** `* TODO Parent` has only `** KILL Child` and `** DONE Other`
- **THEN** it completes

#### Scenario: Deeper and checkbox-keyword children
- **WHEN** Parent has `*** TODO Grandchild` under `** note`, or a `** [ ] Child`
- **THEN** completing Parent is refused

#### Scenario: Ordered siblings
- **WHEN** a parent has `:ORDERED: t` with `** TODO First` then `** TODO Second`
- **THEN** completing Second is refused and completing First is allowed

### Requirement: Logging overrides refuse writes
The system SHALL refuse completion and reschedule when the note overrides logging: a `#+STARTUP:` logging keyword, a `#+TODO:`, `#+SEQ_TODO:` or `#+TYP_TODO:` line, a `#+PROPERTY:` for `LOGGING`, `LOG_INTO_DRAWER` or `REPEAT_TO_STATE`, or a `LOGGING` or `LOG_INTO_DRAWER` property on the heading or an ancestor. The reason SHALL be "This note has its own logging settings. Change it in Emacs.".

#### Scenario: Startup keyword
- **WHEN** a note has `#+startup: nologrepeat` and the user taps a task's checkbox
- **THEN** nothing is written and the reason is shown

#### Scenario: Reschedule logging
- **WHEN** a note has `#+startup: logreschedule` and the user picks a new date
- **THEN** nothing is written and the reason is shown

### Requirement: Repeaters the app will not move
The system SHALL refuse completion, with "Complete this repeating task in Emacs.", when an active repeating timestamp stands in the heading line or the entry body outside source and example blocks, when a repeater is in hours, when a date range has a repeater on one end only, or when `REPEAT_TO_STATE` is not an open task keyword.

#### Scenario: Repeater only in the body
- **WHEN** `* TODO Water the beds\nRemember <2026-12-20 Sun +1w>\n` is tapped
- **THEN** nothing is written. This is narrower than Org, which would keep `TODO` and move the body date; the first version wrongly wrote `DONE`

#### Scenario: Repeater inside a block
- **WHEN** the only repeating stamp is between `#+begin_src` and `#+end_src`
- **THEN** the task completes to DONE, as in Org

#### Scenario: Inactive stamp or child
- **WHEN** the only repeater is `[2026-12-20 Sun +1w]`, or is under a child heading
- **THEN** the task completes to DONE

#### Scenario: Hour repeater
- **WHEN** a task has `SCHEDULED: <2026-12-20 Sun 09:00 +2h>`
- **THEN** completion is refused

### Requirement: Disabled controls say why
The system SHALL keep a checkbox or reschedule control it cannot use visible, dimmed to 50% and focusable (`aria-disabled`), writing nothing, when the write is refused, the device is offline or writes are disabled. A tap SHALL give the reason: a refusal in the row; offline, "Completing needs a connection."; read-only, "Saving is paused, so tasks can't be completed." The refusal check SHALL run again on the current text before any write.

#### Scenario: Offline
- **WHEN** the device is offline and the user taps a checkbox
- **THEN** nothing is written and "Completing needs a connection." is shown, and no completion is queued

#### Scenario: Read-only mode
- **WHEN** writes are disabled by the server and the user taps a checkbox
- **THEN** nothing is written, "Saving is paused, so tasks can't be completed." is shown, and the shell's existing paused-saving banner is visible

#### Scenario: Refused before writing
- **WHEN** a subtask was added elsewhere after the list loaded and the user taps the checkbox
- **THEN** nothing is written and the subtasks reason is shown

### Requirement: Repeating rows and offline reading
The system SHALL give a repeating task a dashed 2px box and a "repeats +1w" chip showing the repeater. Offline, the list SHALL stay readable from the device's cache under a muted line in the style of Find's "From cache" line, reading "Offline. From cache, updated <relative time>. Completing needs a connection.", and the sync status SHALL NOT change to a new Offline state.

#### Scenario: Repeating task
- **WHEN** an online user taps the checkbox of `* TODO Water the beds` with `SCHEDULED: <2026-12-20 Sun +1w>`
- **THEN** the repeat is completed; before the tap its box is dashed, not dimmed, with the "repeats +1w" chip

#### Scenario: LOOP
- **WHEN** the user taps the checkbox of a LOOP task with no repeater
- **THEN** it completes to DONE like any one-off task

#### Scenario: Reading offline
- **WHEN** the device is offline
- **THEN** Agenda and Backlog list the tasks cached at the last sync under the offline line, and rows open their notes from the cache

### Requirement: Repeat completion moves the task on
The system SHALL complete a task whose SCHEDULED or DEADLINE has a `+`, `++` or `.+` repeater (`d`, `w`, `m`, `y`; value above zero) as `org-todo` to DONE does: keyword back to `TODO`, or to the heading's own `REPEAT_TO_STATE`; repeating dates moved; `CLOSED:` removed; `LAST_REPEAT` set; a `State "DONE"` line added. Examples complete on Sun 2026-12-20 at 13:42.

#### Scenario: Restart from today, weekly
- **WHEN** `* TODO Water the beds\nSCHEDULED: <2026-12-01 Tue .+1w>\nbody\n` is completed
- **THEN** the text is `* TODO Water the beds\nSCHEDULED: <2026-12-27 Sun .+1w>\n:PROPERTIES:\n:LAST_REPEAT: [2026-12-20 Sun 13:42]\n:END:\n- State "DONE"       from "TODO"       [2026-12-20 Sun 13:42]\nbody\n`

#### Scenario: Keyword returns to TODO
- **WHEN** `* WAIT Water the beds` with a weekly repeater is completed
- **THEN** the heading is `* TODO Water the beds` and the log line is `- State "DONE"       from "WAIT"       [2026-12-20 Sun 13:42]`

#### Scenario: Named return state
- **WHEN** that task has `:REPEAT_TO_STATE: WAIT` in its drawer
- **THEN** the heading stays `* WAIT Water the beds`, and `:LAST_REPEAT:` is added after `:REPEAT_TO_STATE:`

### Requirement: Repeat date arithmetic
The system SHALL move each repeating planning date: `+` by one interval from the old date, even if still past; `++` by one interval, repeated until after today; `.+` to today plus one interval. Weeks are seven days. Months and years overflow into the next month, at every `++` step. The day name SHALL be recomputed.

#### Scenario: Plain and catch-up repeaters
- **WHEN** `SCHEDULED: <2026-12-01 Tue +1w>` and `<2026-12-01 Tue ++1w>` are each completed
- **THEN** the dates become `<2026-12-08 Tue +1w>` and `<2026-12-22 Tue ++1w>`

#### Scenario: A date still in the future
- **WHEN** `<2026-12-24 Thu +1w>`, `<2026-12-24 Thu ++1w>` and `<2026-12-24 Thu .+1w>` are completed
- **THEN** they become `<2026-12-31 Thu +1w>`, `<2026-12-31 Thu ++1w>` and `<2026-12-27 Sun .+1w>`

#### Scenario: Catch-up passes today
- **WHEN** `SCHEDULED: <2026-12-13 Sun ++1w>` is completed
- **THEN** it becomes `<2026-12-27 Sun ++1w>`, not today

#### Scenario: Month ends and leap days
- **WHEN** `DEADLINE: <2027-01-31 Sun +1m>`, `<2026-10-31 Sat ++1m>` and `<2028-02-29 Tue +1y>` are completed
- **THEN** they become `<2027-03-03 Wed +1m>`, `<2027-01-01 Fri ++1m>` and `<2029-03-01 Thu +1y>`

### Requirement: Repeat keeps and drops planning parts
The system SHALL keep a time, time range, `-Nd` warning and both ends of a date range on a moved date, drop a `--Nd` warning as Org does, remove a SCHEDULED that has no repeater, keep a DEADLINE that has none, and leave other planning bytes unchanged.

#### Scenario: Time, range and warning are kept
- **WHEN** `SCHEDULED: <2026-12-20 Sun 09:00-10:30 .+1w>` and `DEADLINE: <2026-12-24 Thu +1w -2d>` are completed
- **THEN** they become `<2026-12-27 Sun 09:00-10:30 .+1w>` and `<2026-12-31 Thu +1w -2d>`

#### Scenario: Double-dash warning
- **WHEN** `DEADLINE: <2026-12-24 Thu ++1w --2d>` is completed
- **THEN** it becomes `DEADLINE: <2026-12-31 Thu ++1w>`

#### Scenario: Scheduled without a repeater is removed
- **WHEN** `SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu +1w>` is completed
- **THEN** the planning line is `DEADLINE: <2026-12-31 Thu +1w>`

#### Scenario: Deadline without a repeater stays
- **WHEN** `DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun +1w>` is completed
- **THEN** the planning line is `DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-27 Sun +1w>`

### Requirement: Repeat record placement
The system SHALL use only a property drawer directly under the planning line, else create one there. It SHALL replace `LAST_REPEAT` (key matched without regard to case), else add it last. The log line SHALL go after that drawer and following blank lines, above anything else. A new drawer and the log line take the planning line's indentation. Line endings follow the file, which ends with a line break exactly when it did before.

#### Scenario: Drawer not under planning
- **WHEN** body text stands between the planning line and a `:PROPERTIES:` drawer
- **THEN** a new drawer is created under planning and the lower one is left as it is

#### Scenario: Lower-case key
- **WHEN** the drawer holds `:last_repeat: [2026-12-06 Sun 08:00]`
- **THEN** that line becomes `:LAST_REPEAT: [2026-12-20 Sun 13:42]`, with no second property

#### Scenario: Second completion
- **WHEN** an entry has `:LAST_REPEAT: [2026-12-13 Sun 08:00]` and below the drawer `- State "DONE"       from "TODO"       [2026-12-13 Sun 08:00]`
- **THEN** the property's value is replaced and the new log line goes directly above the old one

#### Scenario: Blank line before the body
- **WHEN** `* TODO Water the beds\nSCHEDULED: <2026-12-20 Sun +1w>\n\nbody\n` is completed
- **THEN** the text is `* TODO Water the beds\nSCHEDULED: <2026-12-27 Sun +1w>\n:PROPERTIES:\n:LAST_REPEAT: [2026-12-20 Sun 13:42]\n:END:\n\n- State "DONE"       from "TODO"       [2026-12-20 Sun 13:42]\nbody\n`

#### Scenario: Indented planning line
- **WHEN** `** TODO Water the beds\n   SCHEDULED: <2026-12-20 Sun +1w>\n   body\n` is completed
- **THEN** the text is `** TODO Water the beds\n   SCHEDULED: <2026-12-27 Sun +1w>\n   :PROPERTIES:\n   :LAST_REPEAT: [2026-12-20 Sun 13:42]\n   :END:\n   - State "DONE"       from "TODO"       [2026-12-20 Sun 13:42]\n   body\n`

### Requirement: Rescheduling a task
The system SHALL let the user set, change or clear an open task's SCHEDULED date and DEADLINE date, one at a time, each as one note save, repeating tasks included. Clearing a date that carries a repeater SHALL ask first, saying the task will stop repeating. Choosing the date the item already has SHALL write nothing. A closed task SHALL NOT be rescheduled.

#### Scenario: Same date
- **WHEN** the user picks the date the item already has
- **THEN** nothing is written and no commit is made

#### Scenario: Stop repeating
- **WHEN** the user clears a `SCHEDULED: <2026-12-20 Sun +1w>`
- **THEN** the app asks before writing

#### Scenario: Changed elsewhere
- **WHEN** the save overlaps a change made on another device
- **THEN** nothing is committed and the row shows the conflict actions of "A conflict stays in the row"

### Requirement: Where a new date is written
The system SHALL write a set or changed date as `org-schedule` and `org-deadline` do: that item first on the planning line, one space, then the rest. With no planning line, a new unindented line goes directly under the heading, above any drawer. Any `CLOSED:` item is removed. Only the planning line changes.

#### Scenario: Add to a task with no planning line
- **WHEN** SCHEDULED is set to 2026-12-28 on `* TODO Order seed\n:PROPERTIES:\n:ID: sample-id\n:END:\n`
- **THEN** the text is `* TODO Order seed\nSCHEDULED: <2026-12-28 Mon>\n:PROPERTIES:\n:ID: sample-id\n:END:\n`

#### Scenario: Adding the other kind goes first
- **WHEN** DEADLINE is set to 2026-12-28 on `SCHEDULED: <2026-12-24 Thu>`
- **THEN** the line is `DEADLINE: <2026-12-28 Mon> SCHEDULED: <2026-12-24 Thu>`

#### Scenario: Changing the second item moves it first
- **WHEN** SCHEDULED is changed to 2026-12-28 on `DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun>`
- **THEN** the line is `SCHEDULED: <2026-12-28 Mon> DEADLINE: <2026-12-24 Thu>`

#### Scenario: Stale CLOSED goes
- **WHEN** `CLOSED: [2026-12-01 Tue 08:00] SCHEDULED: <2026-12-20 Sun>` is rescheduled to 2026-12-28
- **THEN** the line is `SCHEDULED: <2026-12-28 Mon>`

#### Scenario: Blank line before an old stamp
- **WHEN** SCHEDULED is set on `* TODO Order seed\n\nSCHEDULED: <2026-12-20 Sun>\n`
- **THEN** a new planning line goes directly under the heading and the later line is untouched

### Requirement: What a changed date keeps
The system SHALL keep a changed item's repeater, warning or delay period, time of day and time range, drop a date range's end, and recompute the day name.

#### Scenario: Repeater and warning
- **WHEN** `DEADLINE: <2026-12-24 Thu ++1m -3d>` is changed to 2026-12-28
- **THEN** it is `DEADLINE: <2026-12-28 Mon ++1m -3d>`

#### Scenario: Time is kept
- **WHEN** `SCHEDULED: <2026-12-20 Sun 09:00-10:30 +1w>` is changed to 2026-12-28
- **THEN** it is `SCHEDULED: <2026-12-28 Mon 09:00-10:30 +1w>`

#### Scenario: Date range end is dropped
- **WHEN** `SCHEDULED: <2026-12-20 Sun>--<2026-12-22 Tue>` is changed to 2026-12-28
- **THEN** it is `SCHEDULED: <2026-12-28 Mon>`

### Requirement: Clearing a date
The system SHALL clear a date as Org's remove command does: the item goes, the other item and any `CLOSED:` stay, and the planning line goes when nothing is left on it. Whitespace Org leaves behind SHALL be left too.

#### Scenario: Clear one of two
- **WHEN** SCHEDULED is cleared on `SCHEDULED: <2026-12-20 Sun> DEADLINE: <2026-12-24 Thu>`
- **THEN** the line is `DEADLINE: <2026-12-24 Thu>`

#### Scenario: Clear the only item
- **WHEN** SCHEDULED is cleared on `* TODO Order seed\nSCHEDULED: <2026-12-20 Sun>\nbody\n`
- **THEN** the text is `* TODO Order seed\nbody\n`

### Requirement: Undo after completing to DONE
The system SHALL, when a task is completed to DONE, show the app's toast "Marked DONE: <title>" (title cut to one line, 4 seconds) with Undo. Undo SHALL save the inverse edit: the earlier keyword, without the added `CLOSED:` stamp and any planning line the completion created. It SHALL be refused, writing nothing, when the section no longer holds what the completion wrote.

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

### Requirement: Undo for reschedule and repeat
The system SHALL offer Undo after a reschedule or repeat completion, restoring the section's previous bytes as a second save, refused when the section no longer holds what the write left. The toast SHALL read "Moved to <date>: <title>" for a repeat, and "Scheduled <date>: <title>", "Due <date>: <title>" or "Date removed: <title>" for a reschedule.

#### Scenario: Undo a repeat
- **WHEN** the user completes a weekly task and taps Undo
- **THEN** the note's bytes equal the bytes before, with `LAST_REPEAT` and the log line gone

#### Scenario: Toast names the next date
- **WHEN** a task titled "Water the beds" moves to Dec 27
- **THEN** the toast reads "Moved to Dec 27: Water the beds" with Undo

#### Scenario: Changed meanwhile
- **WHEN** the section changed after the write and the user taps Undo
- **THEN** nothing is written and the toast says "Couldn't undo: this task changed."

### Requirement: Adding a task
The system SHALL let the user add a task from the Tasks area: a one-line title and an optional scheduled or deadline date. It SHALL append `* TODO <title>` to today's journal note (the device's date) as `journal-today` "Add a topic" does, creating the file if needed, with any planning line directly under the heading. It SHALL refuse an empty, multi-line or stars-only title, or one holding a repeating timestamp.

#### Scenario: Undated
- **WHEN** the user adds `Order seed potatoes` with no date on 2026-12-20
- **THEN** the day's file ends with a blank line, `* TODO Order seed potatoes` and a blank line, and the task is in Backlog

#### Scenario: Scheduled
- **WHEN** the user adds it scheduled 2026-12-28
- **THEN** the appended lines are `* TODO Order seed potatoes\nSCHEDULED: <2026-12-28 Mon>`

#### Scenario: Deadline
- **WHEN** the user adds it with a deadline of 2026-12-28
- **THEN** the planning line is `DEADLINE: <2026-12-28 Mon>`

#### Scenario: No file yet
- **WHEN** today has no journal note
- **THEN** it is created with the standard header and the task

#### Scenario: A future date still lands today
- **WHEN** the date chosen is next month
- **THEN** the task is still in today's journal

### Requirement: Overdue badge
The system SHALL show on the Tasks tab and the sidebar entry the number of open, unarchived tasks dated before today, hidden at zero, "99+" above 99. It SHALL be computed from the device's task list, so it works offline, and SHALL update after a write, a sync or a change of day. The accessible name SHALL include the count.

#### Scenario: Overdue only
- **WHEN** 2 tasks are overdue and 4 are due today
- **THEN** the badge shows 2

#### Scenario: None
- **WHEN** no task is overdue
- **THEN** no badge is shown

#### Scenario: Clears on completion
- **WHEN** the last overdue task is completed
- **THEN** the badge goes without a reload

#### Scenario: Accessible name
- **WHEN** 3 tasks are overdue
- **THEN** the tab's name is "Tasks, 3 overdue"

### Requirement: Limits of the second version
The system SHALL NOT, in this version: complete or reschedule tasks offline or queue either; complete hour repeaters; group, order or warn by warning periods or time of day; edit a time of day or a repeater; change a keyword other than by completing; or reopen a closed task.

#### Scenario: No early warning
- **WHEN** a task is due in 10 days with `-14d`
- **THEN** it is in Backlog under Later, not in Agenda

#### Scenario: No time editing
- **WHEN** the user reschedules a task that has a time
- **THEN** only the date can be chosen and the time is kept

## REMOVED Requirements

### Requirement: What counts as a task
**Reason**: Split into smaller requirements, with repeating tasks and refusals added.
**Migration**: Every scenario is carried into the added requirements of this change.

### Requirement: Task dates and the date a task is grouped by
**Reason**: Split into smaller requirements. One behaviour is reversed on purpose: LOOP with no repeater is no longer repeating.
**Migration**: Scenarios are carried into the added requirements; the LOOP ones now expect an ordinary completion.

### Requirement: Complete a task
**Reason**: Split into smaller requirements, with repeating tasks and refusals added.
**Migration**: Every scenario is carried into the added requirements of this change.

### Requirement: Completion is disabled, not hidden, when it cannot be saved
**Reason**: Split into smaller requirements. One behaviour is reversed on purpose: LOOP with no repeater is no longer repeating.
**Migration**: Scenarios are carried into the added requirements; the LOOP ones now expect an ordinary completion.

### Requirement: Undo names the task
**Reason**: A repeat completion shows a different toast.
**Migration**: See "Undo after completing to DONE" and "Undo for reschedule and repeat".

### Requirement: Limits of the first version
**Reason**: Most limits are lifted by this change.
**Migration**: What remains is in "Limits of the second version".
