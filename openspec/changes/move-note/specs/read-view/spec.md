## ADDED Requirements

### Requirement: Move a note to another folder
The system SHALL offer "Move to…" in the note header's "…" menu, after the MOC actions, for a file note that is not the root note, and SHALL open a sheet with the folders the server lists (the notes root first, as "Notes root"), a search field that has the focus, and for each folder its name with its parent path below it. Choosing a folder SHALL only select it; the primary button SHALL name the destination ("Move to <folder>", "Choose a folder" until one is chosen, "Moving…" while sent) and the destination file path SHALL be shown. The note's current folder SHALL be shown, disabled and marked "Current". When the destination's top-level folder gives the note another type than it has, the sheet SHALL say so before the button; the move is still allowed and no tags are rewritten. A move SHALL close the sheet and show a toast "Moved to <folder>" with Undo for 4 seconds, which moves the note back; the open note stays open and is read again so its path is current. A refusal SHALL keep the sheet open and show the server's message (a name collision adds "Pick another folder."; a folder that is gone clears the selection and refreshes the list). The item SHALL be disabled, focusable and announced with the reason, offline ("Moving needs a connection."), while this device holds unsynced text of the note ("Sync your changes before moving this note.") and while the note is in conflict.

#### Scenario: Menu entry
- **WHEN** a file note is open in Read mode and the "…" menu is opened
- **THEN** it lists "Link to MOC" and then "Move to…"; for the root note there is no "Move to…"

#### Scenario: Move with Undo
- **WHEN** the user chooses `archive`, presses "Move to archive" and the server moves the note
- **THEN** the sheet closes, the toast reads "Moved to archive" with Undo for 4 seconds, the note is read again, and Undo moves it back to its previous folder ("Moved back to <folder>")

#### Scenario: Type changes
- **WHEN** the user chooses `maps` for an untagged note under `permanent/`
- **THEN** the sheet says moving into maps makes it a MOC in Pocket and that the file itself does not change, and the move is still allowed

#### Scenario: Name taken
- **WHEN** the server answers that the destination already holds a note file of that name
- **THEN** the sheet stays open with the server's message and "Pick another folder.", the choice kept, and nothing is moved

#### Scenario: Folder gone
- **WHEN** the server answers that the chosen folder no longer exists
- **THEN** the sheet shows the message and that the list was refreshed, clears the choice and reloads the folders

#### Scenario: Unavailable
- **WHEN** the device is offline, holds an unsynced draft of the note, or the note is in conflict
- **THEN** "Move to…" is disabled with the reason under the menu items and nothing opens

#### Scenario: Long and deep names
- **WHEN** a folder has a long or deeply nested path
- **THEN** its name wraps instead of being cut off, its parent path truncates from the left so the nearest parent shows, and the whole path is available as the row's title
