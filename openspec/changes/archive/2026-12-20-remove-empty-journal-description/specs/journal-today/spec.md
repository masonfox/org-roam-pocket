# Spec Delta

## MODIFIED Requirements

### Requirement: Empty day
The system SHALL show, for a day with no file, an icon, the heading "Nothing written today yet" (or "Nothing written on this day yet" for another day), and the actions "Start a topic" and "Open yesterday". It SHALL NOT show a note describing the file, ID or title the first line creates.

#### Scenario: No entry yet
- **WHEN** today's file does not exist
- **THEN** the empty state is shown and no file is created until the user adds text

#### Scenario: No first-line description
- **WHEN** the empty day is shown
- **THEN** no text naming `journal/<date>.org`, the day's ID or its title appears in it
