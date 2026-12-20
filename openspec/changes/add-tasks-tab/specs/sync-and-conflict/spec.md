# Spec Delta

## ADDED Requirements

### Requirement: A task completion is a note save
The system SHALL make a task completion, and its Undo, through the same save as any note edit: the whole file text with the one heading's edit spliced into the text the task was read from, sent with that text's revision as its base. The commit SHALL use the standard message (`#pocket: UPDATE <file name> - <time>`) and device trailer, the fast-forward-only push, the three-way merge before conflict and the status vocabulary; an edit against an older revision SHALL be merged when the changes do not overlap and SHALL open a conflict when they do, with nothing committed and no draft written for the completion. Saving SHALL NOT need a new write route.

#### Scenario: Disjoint change elsewhere
- **WHEN** Emacs changed another section of the same file after the app loaded it, and the user completes a task
- **THEN** both changes are kept in one merged file and the completion succeeds without a conflict

#### Scenario: Overlapping change
- **WHEN** Emacs changed the same heading's lines after the app loaded it
- **THEN** nothing is committed for the completion, the conflict is recorded, the status shows Conflict, and the row shows the "Not completed" state of `tasks`

#### Scenario: Not synced
- **WHEN** the commit is made but the push fails
- **THEN** the status shows Not synced as for any save, and the row shows the task as completed

#### Scenario: Commit message
- **WHEN** a task in `sample_note.org` is completed at 9:41 AM on 2026-12-13
- **THEN** the commit message is `#pocket: UPDATE sample_note.org - 2026-12-13 09:41 AM`
