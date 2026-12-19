# Spec Delta

## MODIFIED Requirements

### Requirement: Bar follows the keyboard
In the full-note editor the system SHALL keep the accessory bar attached above the iOS keyboard and the cursor line visible when the keyboard opens. In a section field (a heading edited in place) the system SHALL NOT fix the toolbar to the keyboard: on a phone the toolbar SHALL sit inside the field's card, directly under the text, and the card SHALL end above the on-screen keyboard and the browser's form bar, so Save and Cancel stay visible with the keyboard up.

#### Scenario: Keyboard opens at the bottom of a long note
- **WHEN** the cursor is on the last line and the keyboard opens
- **THEN** the line is visible above the accessory bar

#### Scenario: Section field with the keyboard up
- **WHEN** a section field is open on a phone and the keyboard is up, with or without the browser's form bar above it
- **THEN** the toolbar is directly under the text inside the card, the card ends above the keyboard and the form bar, and Save and Cancel are fully visible

#### Scenario: Section field with the keyboard down
- **WHEN** a section field is open on a phone and the keyboard is down
- **THEN** the card is in the page with the toolbar still directly under the text, and no bar floats over the page

#### Scenario: Picker or tag prompt over a section field
- **WHEN** the link picker or the tag prompt opens from a section field's toolbar and then closes
- **THEN** the toolbar stays in place under the text throughout
