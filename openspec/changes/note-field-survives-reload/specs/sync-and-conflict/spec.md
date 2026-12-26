## MODIFIED Requirements

### Requirement: Pull on open and on a schedule
The system SHALL pull on app open, when the app returns to the foreground, and every 60 seconds while visible, then refresh the index and any open note. While a heading's section field is open, the note's view SHALL keep the text the field opened on, and SHALL show the refreshed note when the field closes: a refresh never replaces what was typed in the field.

#### Scenario: Emacs edit appears
- **WHEN** a note changed upstream and the app is open in Read mode on it
- **THEN** the view updates without user action within one pull cycle

#### Scenario: Pull under an open section field
- **WHEN** a note changed upstream while one of its section fields holds typed text
- **THEN** the field keeps that text, and the view shows the upstream change once the field closes
