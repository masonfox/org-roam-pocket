## ADDED Requirements

### Requirement: The file being written is not a parent
When a note is created from a writing field's link picker, the system SHALL NOT accept the file that field writes to as the new note's parent MOC, since creating would rewrite that file under unsaved text. It SHALL say "You are writing in “X”, so it can't be the parent here. Choose another, or link them after you save." and keep the parent as it was.

#### Scenario: Picking the open note
- **WHEN** the user picks the note of the open field in the parent picker
- **THEN** no parent is set and the sentence is announced
