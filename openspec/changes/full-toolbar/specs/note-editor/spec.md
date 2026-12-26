## MODIFIED Requirements

### Requirement: Keyboard accessory bar
The system SHALL show, above the on-screen keyboard, a bar with 44px targets for: insert link, heading level down (H−), heading level up (H+), new sibling heading (`*`), list item (`-`), TODO toggle, tag (`:#:`), bold, italic and block quote.

#### Scenario: Heading level up
- **WHEN** the cursor is on `** Topic` and the user taps H+
- **THEN** the line becomes `* Topic` and the cursor stays in place

#### Scenario: New sibling heading
- **WHEN** the cursor is on a level-2 heading and the user taps `*`
- **THEN** a new level-2 heading line is inserted below the current heading's body and the cursor is placed after the stars

#### Scenario: TODO toggle cycles
- **WHEN** the user taps TODO on `* Task`, then again, then again
- **THEN** the line becomes `* TODO Task`, then `* DONE Task`, then `* Task`

#### Scenario: Tag helper
- **WHEN** the user taps `:#:` on a heading
- **THEN** a tag prompt opens with existing tags suggested and the choice is written in org tag syntax at the end of the heading

## ADDED Requirements

### Requirement: One toolbar on every surface
Every formatting toolbar, on every editing surface and at every width, SHALL offer the accessory bar's actions in one row that scrolls sideways, with a fade on a side that has more. A swipe SHALL scroll it without firing an action or moving focus. Cancel, Save or Add and Full screen SHALL NOT scroll with it. Offline, section fields and composers SHALL leave out insert link.

#### Scenario: Bold on a selection
- **WHEN** the user selects `frost` and taps Bold, then taps Bold again
- **THEN** the text reads `*frost*` with `frost` selected, then `frost`

#### Scenario: Block quote
- **WHEN** the cursor is on a body line `Water early.` and the user taps Block quote, then taps it again
- **THEN** the line sits between `#+begin_quote` and `#+end_quote` lines, then stands alone as before

#### Scenario: Narrow phone
- **WHEN** a section field is open at 320px
- **THEN** the actions scroll sideways in one row, and Cancel and Save are fully visible
