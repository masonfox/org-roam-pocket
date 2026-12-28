# Spec Delta

## ADDED Requirements

### Requirement: Composer closes once the add is stored
The system SHALL free the composer as soon as a new entry is stored on the device, without waiting for the server: Quick Add and Add under close, and the field under the header empties.

#### Scenario: Quick Add
- **WHEN** the user taps Add in Quick Add with a server that takes ten seconds
- **THEN** Quick Add closes and shows the card within half a second, with no "Adding…"

#### Scenario: Add under
- **WHEN** the user taps Add in a subtopic composer
- **THEN** the composer closes and another composer can be used at once

### Requirement: An open subtopic composer follows its heading
The system SHALL keep an open subtopic composer and its text under its heading when an earlier add changes what comes before that heading.

#### Scenario: Earlier add lands while typing
- **WHEN** a subtopic is added under the first topic and lands while the composer is open under the second
- **THEN** the composer stays under the second topic with its text, and Add works
