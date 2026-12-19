# moc-linking Specification

## Purpose

Defines the two-sided link between a note and its parent MOC (a `#+parent` line in the note and an entry in the MOC), mirroring the maintainer's Emacs link-to-MOC command, so notes the app links look exactly as if Emacs had linked them. Extract-heading-to-note is phase 2 and is listed here only as a non-goal for the MVP.

## Requirements

### Requirement: Choose a MOC
The system SHALL let the user link a note to a parent by picking from notes tagged `moc` and the root note (the note at the configured `ROOT_NOTE_PATH`, see `deployment`), using the link picker restricted to those.

#### Scenario: Picker restriction
- **WHEN** the user taps "Link to MOC" on a note without a `#+parent` line, or taps "Choose a different MOC"
- **THEN** only MOC-tagged notes and the root note are offered

### Requirement: Follow an existing parent
The system SHALL, when the note already has a `#+parent`, open the parent on "Link to MOC" and offer "Choose a different MOC" as a separate action.

#### Scenario: Already linked
- **WHEN** the note has a parent and the user taps "Link to MOC"
- **THEN** the parent note opens

### Requirement: Parent line
The system SHALL write `#+parent: [[id:<MOC ID>][<MOC title>]]`, replacing an existing `#+parent` line in place, otherwise inserting after the last of the `#+title`, `#+created` and `#+filetags` lines, otherwise after the file's property drawer.

#### Scenario: No parent yet
- **WHEN** a note with `#+title`, `#+created` and `#+filetags` is linked
- **THEN** the `#+parent` line is the line directly after `#+filetags`

#### Scenario: Change the parent
- **WHEN** a note with a `#+parent` line is relinked to another MOC
- **THEN** that line is replaced and no second `#+parent` line exists

#### Scenario: Previous MOC is not edited
- **WHEN** a note is relinked from one MOC to another
- **THEN** only the note and the new MOC are written; the previous MOC's entry is left as it is

### Requirement: Entry in the MOC
The system SHALL add `- [[id:<note ID>][<note title>]]` under the MOC's target heading, appended to the heading's own text before any sub-heading, and SHALL skip adding when the MOC already contains a link to that ID.

#### Scenario: Append to Notes
- **WHEN** a note is linked to a MOC that has a `* Notes` heading with two entries
- **THEN** the new entry is the third list item under `* Notes`

#### Scenario: Missing heading
- **WHEN** the MOC has no heading with the target name
- **THEN** a blank line and `* <heading>` are appended at the end of the file and the entry placed under it

#### Scenario: Already listed
- **WHEN** the MOC already links to the note's ID
- **THEN** the MOC file is not modified

#### Scenario: Missing entry repaired
- **WHEN** the user links a note whose `#+parent` is already this MOC, and the MOC does not link to the note's ID
- **THEN** the missing entry is added to the MOC as for any link, the note is not modified (a one-file commit), the toast "Linked to <MOC title>" with Undo is shown, and Undo removes only that entry

#### Scenario: Both sides already in place
- **WHEN** the user links a note whose `#+parent` is already this MOC, and the MOC already links to the note's ID
- **THEN** nothing is written and the message "This note is already linked to “<MOC title>”." is shown

### Requirement: Target heading
The system SHALL use the heading `Notes` for every parent except the root note, and for the root note SHALL use `Maps of Content` when the linked note is tagged `moc` and `Other Higher-Order Notes` otherwise.

#### Scenario: Link a MOC under root
- **WHEN** a MOC is linked to the root note
- **THEN** the entry goes under `* Maps of Content` in `root.org`

#### Scenario: Link a plain note under root
- **WHEN** a non-MOC note is linked to the root note
- **THEN** the entry goes under `* Other Higher-Order Notes`

### Requirement: Top and nest tag
The system SHALL, when the linked note is itself tagged `moc`, set `top` if the parent is the root note and `nest` otherwise, removing any previous `top` or `nest`, keeping other tags, and appending the new tag last in `#+filetags`.

#### Scenario: MOC under root becomes top
- **WHEN** a note tagged `:moc:` is linked to the root note
- **THEN** its `#+filetags` becomes `:moc:top:`

#### Scenario: Relink top MOC under another MOC
- **WHEN** a note tagged `:moc:top:` is relinked to a normal MOC
- **THEN** its `#+filetags` becomes `:moc:nest:`

#### Scenario: Non-MOC tags are left alone
- **WHEN** a note without the `moc` tag is linked
- **THEN** its `#+filetags` is unchanged

### Requirement: Cannot be its own parent
The system SHALL refuse to link a note to itself and show "A note can't be its own MOC".

#### Scenario: Self link
- **WHEN** the user picks the current note as its own MOC
- **THEN** nothing is written and the message is shown

### Requirement: Atomic two-sided write
The system SHALL write both files in one commit, and if either side fails, SHALL write neither.

#### Scenario: Push rejected
- **WHEN** the combined commit cannot be pushed
- **THEN** nothing is written, both files stay as they were, a refusal ending "Nothing was linked. Try again." is shown and the user can try again (never one side only, and never left pending as Not synced)

### Requirement: Link confirmation with undo
The system SHALL confirm with the toast "Linked to <MOC title>" with an Undo action for 4 seconds.

#### Scenario: Undo
- **WHEN** the user taps Undo within 4 seconds
- **THEN** a follow-up commit restores both files to their previous text

### Requirement: Extract heading is phase 2
The system SHALL NOT include extract-heading-to-note in the MVP; it is planned as phase 2 as the promotion of a heading to a new note under `permanent/` that leaves a link behind.

#### Scenario: MVP scope
- **WHEN** the MVP acceptance checks run
- **THEN** none require an extract-heading action
