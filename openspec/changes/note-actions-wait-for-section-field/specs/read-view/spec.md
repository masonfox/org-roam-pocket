## ADDED Requirements

### Requirement: Note actions wait for an open section field
While a section field is open on the note view, the system SHALL NOT let the note be moved, deleted or linked: each such action SHALL be disabled and announced with "Sync your changes before <moving|deleting|linking> this note."

#### Scenario: Link to MOC on a note with a parent
- **WHEN** a field is open and the note already has a parent
- **THEN** "Link to MOC" stays available, since it only opens the parent

#### Scenario: A field is open
- **WHEN** a heading's field is open and the user opens "…"
- **THEN** the move, delete and link actions are disabled with their reasons and nothing opens

#### Scenario: The field is closed again
- **WHEN** the user cancels or saves the field
- **THEN** the actions work as before
