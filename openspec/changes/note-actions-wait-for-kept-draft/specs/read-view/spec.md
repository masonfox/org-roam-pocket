## RENAMED Requirements

- FROM: `### Requirement: Note actions wait for an open section field`
- TO: `### Requirement: Note actions wait for unsettled text`

## MODIFIED Requirements

### Requirement: Note actions wait for unsettled text
While this device holds unsettled text of the note on the note view (a section field open, a draft a section field or the note's editor keeps, a save out, or only the device's copy on screen), or the note is in conflict, the system SHALL NOT let the note be moved, deleted or linked. "Move to…", "Delete note" and the MOC link actions SHALL be disabled and announced with one shared reason: "This note has an unresolved sync conflict. Resolve it first." for a kept conflict, else "Sync your changes before moving this note.". While offline each action keeps its own connection reason.

#### Scenario: A field is open
- **WHEN** a heading's field is open and the user opens "…"
- **THEN** the move, delete and link actions are disabled with the reason and nothing opens

#### Scenario: A section draft is kept
- **WHEN** a section field has closed with its draft kept, not synced or in conflict
- **THEN** the move, delete and link actions, and "Add a note to this map", are disabled with the reason

#### Scenario: The note editor keeps a draft
- **WHEN** the note's editor is left for Read and its draft is kept
- **THEN** the same actions are disabled with the reason

#### Scenario: The draft is saved or discarded
- **WHEN** the kept draft is saved or discarded from the note
- **THEN** the actions work as before

#### Scenario: The field is closed again
- **WHEN** the user cancels or saves the field
- **THEN** the actions work as before

#### Scenario: Link to MOC on a note with a parent
- **WHEN** the actions are waiting and the note already has a parent
- **THEN** "Link to MOC" stays available, since it only opens the parent

#### Scenario: After a heading is moved or deleted
- **WHEN** a heading is deleted or moved, or that delete is undone, and the change is saved
- **THEN** the note's actions work without reopening the note

### Requirement: Delete note
The system SHALL offer "Delete note" as the last item of the note header's "…" menu, styled as destructive, for every note except the root note. Choosing it SHALL open a confirmation titled "Delete <title>?" that states how many notes link to it, with Cancel (focused) and Delete. Confirming SHALL delete the note's file, return to the previous screen and show the toast "Deleted <title>" with Undo for 4 seconds. Undo SHALL restore the file with the text shown. While the device is offline the item SHALL be disabled with the reason "Deleting needs a connection." While this device holds unsettled text of the note, or the note is in conflict, the item SHALL be disabled with the reason "Move to…" gives (requirement "Note actions wait for unsettled text"). Links to the deleted note SHALL be left as written and show as missing.

#### Scenario: Delete from the menu
- **WHEN** the user opens "…", chooses "Delete note" and confirms
- **THEN** the note is removed, the previous screen shows, and the toast "Deleted <title>" with Undo appears

#### Scenario: Confirmation names the damage
- **WHEN** three notes link to the note and the user chooses "Delete note"
- **THEN** the dialog reads "Delete <title>?" and says "3 notes link here and will show a missing link."

#### Scenario: One or no linking note
- **WHEN** one note links to the note, or none does, and the user chooses "Delete note"
- **THEN** the dialog says "1 note links here and will show a missing link." or "No other notes link here."

#### Scenario: Cancel
- **WHEN** the user presses Cancel or Escape in the dialog
- **THEN** nothing is deleted and focus returns to "…"

#### Scenario: Undo
- **WHEN** the user taps Undo within 4 seconds
- **THEN** the note is back at its path with the text it had, and the toast closes

#### Scenario: Offline
- **WHEN** the device is offline
- **THEN** "Delete note" is announced as disabled with "Deleting needs a connection."

#### Scenario: A draft is kept
- **WHEN** a section field or the note's editor has closed keeping its draft
- **THEN** "Delete note" is disabled with the reason "Move to…" gives and nothing opens

#### Scenario: Changed since opened
- **WHEN** the note was changed on the server after the screen loaded and the user confirms
- **THEN** nothing is deleted, the screen says the note changed and reloads it

#### Scenario: Root note
- **WHEN** the user opens the root note's "…" menu
- **THEN** there is no "Delete note" item
