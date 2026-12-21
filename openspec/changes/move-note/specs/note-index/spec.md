## ADDED Requirements

### Requirement: Moved notes keep their identity
The system SHALL treat a note moved to another folder as the same node: its ID, title, aliases, tags and links (links are by ID) unchanged, its file the new path, and it SHALL appear in the new folder and not in the old one as soon as the index is rebuilt. Its derived type SHALL follow the classification rules for the new path.

#### Scenario: Backlinks survive a move
- **WHEN** three notes link to a note by ID and it is moved to another folder
- **THEN** the three backlinks and their links still resolve to it

#### Scenario: Type follows the top-level folder
- **WHEN** an untagged note under `permanent/` is moved into `maps/`
- **THEN** its type is moc, and the move's answer reports the type changing from note to moc

### Requirement: Folder list
The system SHALL list, with the revision of the index, the folders a note can be moved into: every directory of the notes that holds a file, with its parents, sorted, leaving out hidden directories. The notes root is not listed.

#### Scenario: Nested folders
- **WHEN** the notes hold `archive/2026/q4/x.org`
- **THEN** the list has `archive`, `archive/2026` and `archive/2026/q4`
