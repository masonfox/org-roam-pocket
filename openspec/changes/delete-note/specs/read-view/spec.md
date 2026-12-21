## ADDED Requirements

### Requirement: Delete note
The system SHALL offer "Delete note" as the last item of the note header's "…" menu, styled as destructive, for every note except the root note. Choosing it SHALL open a confirmation titled "Delete <title>?" that states how many notes link to it, with Cancel (focused) and Delete. Confirming SHALL delete the note's file, return to the previous screen and show the toast "Deleted <title>" with Undo for 4 seconds. Undo SHALL restore the file with the text shown. While the device is offline the item SHALL be disabled with the reason "Deleting needs a connection." Links to the deleted note SHALL be left as written and show as missing.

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

#### Scenario: Changed since opened
- **WHEN** the note was changed on the server after the screen loaded and the user confirms
- **THEN** nothing is deleted, the screen says the note changed and reloads it

#### Scenario: Root note
- **WHEN** the user opens the root note's "…" menu
- **THEN** there is no "Delete note" item
