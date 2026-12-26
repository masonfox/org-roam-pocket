## ADDED Requirements

### Requirement: Create from every writing field
The system SHALL offer the same creation from the picker in a section field, the Add under field or composer and Quick Add as in the note editor, in place and full screen: the New note sheet opens over the field, and once the note exists the link SHALL be inserted at the cursor with focus back in the field. Opening, cancelling or finishing the sheet SHALL NOT change the field's other text or its device draft.

#### Scenario: Create from a field
- **WHEN** the user completes "Create note “Mulch”" from a field's picker
- **THEN** the field holds `[[id:<id>][Mulch]]` where the cursor was, and typing continues after it

#### Scenario: Cancel
- **WHEN** the user closes the sheet, or presses Escape on it
- **THEN** only the sheet closes, nothing is inserted and the picker stays

#### Scenario: Duplicate title
- **WHEN** a note already has the file name and the user chooses "Link to “X”"
- **THEN** the link to the existing note is inserted

#### Scenario: The connection drops with the sheet open
- **WHEN** the device goes offline while the sheet is over a field
- **THEN** the sheet stays with "Creating notes needs a connection", and the link is inserted if the note is created after reconnecting
