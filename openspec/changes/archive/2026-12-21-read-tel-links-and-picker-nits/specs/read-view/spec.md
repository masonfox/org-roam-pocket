## MODIFIED Requirements

### Requirement: Links in the body
The system SHALL show resolved id links as links, `roam:` links to missing notes as a distinct "missing" style, external links as links that open in a new tab, and `tel:` links as links that open the phone dialer (in the same tab, as `mailto:` links do).

#### Scenario: Follow a resolved link
- **WHEN** the user taps a resolved id link
- **THEN** the linked note opens and Back returns to the previous note

#### Scenario: Id link with no matching node
- **WHEN** an id link points at an ID that is not in the index
- **THEN** it is styled as missing and tapping explains the note could not be found

#### Scenario: Tel link
- **WHEN** a note contains `[[tel:+15555550100][Call the farm]]`
- **THEN** the read view shows "Call the farm" as a link to `tel:+15555550100`, and other link types render as before
