## MODIFIED Requirements

### Requirement: Bar follows the keyboard
In the full-note editor the system SHALL keep the accessory bar attached above the iOS keyboard and the cursor line visible when the keyboard opens. In a section field (a heading edited in place) on a phone the same bar, holding the toolbar followed by Cancel and Save, SHALL be shown for as long as the field is open: on the keyboard when it is up, on the tab bar when it is not.

#### Scenario: Keyboard opens at the bottom of a long note
- **WHEN** the cursor is on the last line and the keyboard opens
- **THEN** the line is visible above the accessory bar

#### Scenario: Section field with the keyboard up
- **WHEN** a section field is open on a phone and the keyboard is up
- **THEN** the toolbar, Cancel and Save are in one bar directly above the keyboard

#### Scenario: Section field with the keyboard down
- **WHEN** a section field is open on a phone and the keyboard is down
- **THEN** the same bar rests on the tab bar, so Save and Cancel stay reachable

#### Scenario: Picker or tag prompt over a section field
- **WHEN** the link picker or the tag prompt opens from a section field's toolbar and then closes
- **THEN** the bar stays in place throughout
