## ADDED Requirements

### Requirement: Full screen for section edit and Add under
On a touch device below 1024 px, a section field and an "Add under" field, on Today and on the note view, SHALL offer Full screen: Quick Add's column over the visual viewport, with Cancel, the field's name and the primary action above the field and the bar below it. A change of view SHALL keep the same field with its text, caret, focus and draft. With a mouse and from 1024 px there SHALL be no Full screen.

#### Scenario: Full screen and back
- **WHEN** the user types in a section field, taps Full screen and then the way back
- **THEN** the text and the caret are unchanged, the field keeps the focus and the page is where it was

#### Scenario: Save from full screen
- **WHEN** the user taps Save or Add in full screen
- **THEN** the field closes and the day is shown where it was

#### Scenario: Desktop
- **WHEN** a section field opens with a mouse or from 1024 px
- **THEN** there is no Full screen button

### Requirement: The column in full screen
In full screen the page behind SHALL NOT scroll or take input, the column SHALL move only on the visual viewport's own events, and the field SHALL NOT carry its left rule (in place it does). The tag prompt and link picker SHALL open over it, and a conflicted field SHALL keep its message and actions. Leaving full screen or closing the field from it SHALL return the page to where it was, or to its new end when shorter.

#### Scenario: Keyboard up and down
- **WHEN** the on-screen keyboard closes and opens again in full screen
- **THEN** the column follows the visual viewport and the page does not scroll

### Requirement: Add under star alignment
Today's "Add under" star SHALL be level with its first line, typed or placeholder, on a touch device below 1024 px.

#### Scenario: Placeholder
- **WHEN** the empty "Add under" field shows its placeholder
- **THEN** the star's ink is on the middle of that line
