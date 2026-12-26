## ADDED Requirements

### Requirement: A re-read leaves the open section field alone
While a section field is open on Today or on a note's view, reading the note again (a pull, the reload after a conflict, the offline queue's replay) SHALL NOT replace what was typed in the field or its draft. The view SHALL keep the text the field opened on and SHALL show the newer note once the field closes.

#### Scenario: The day is read again under an open field
- **WHEN** the day changes upstream and is read again while one of its section fields holds typed text
- **THEN** the field keeps that text, and the day shows the upstream change once the field closes
