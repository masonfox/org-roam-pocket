## ADDED Requirements

### Requirement: Quick Add on a touch device
On a touch device below 1024 px, Quick Add SHALL have three views of one field. At rest the day has no field, only a round + button above the tab bar. Tapping it SHALL, in the same tap, show the field where the new heading will land, after the day, with the level-1 star in the margin, and give it the focus. That view SHALL be one column covering the visual viewport: the day and the field in a scroller of their own, and under it one bar with the formatting toolbar, Full screen, Cancel and Add. Full screen SHALL hide the day and put Cancel, the day's name and Add above the field. A change of view SHALL keep the same field with its text, caret and focus. The star SHALL be in the theme's heading star colour, its ink centred on the first line of text within 1 px in both views, for the placeholder and for typed text. In place the field SHALL carry the rule at its left; full screen SHALL NOT. Add SHALL be the shared primary button and keep the theme's accent, dimmed, while disabled. While the column is open the page behind it SHALL NOT scroll, the day and the tab bar SHALL NOT take input, and the column SHALL move only on the visual viewport's own events. Cancel (or Escape) SHALL return to the day where it was and keep the text for the next time. A successful or queued Add SHALL return to the day with the new entry in view. The + button SHALL NOT show while another composer, a section editor or move mode has the bottom of the screen. From 1024 px, and with a mouse, Quick Add SHALL stay the field described in "Today screen".

#### Scenario: Open and write in place
- **WHEN** the user taps + on a phone
- **THEN** the field has the focus after the day's last entry, with the bar directly above the keyboard and the field above the bar

#### Scenario: Full screen and back
- **WHEN** the user types, taps Full screen and then Back to the day
- **THEN** the text and the caret are unchanged and the field keeps the focus

#### Scenario: Cancel keeps the draft
- **WHEN** the user types, taps Cancel and later taps +
- **THEN** the field holds what was typed

#### Scenario: Add returns to the day
- **WHEN** the user types a topic and taps Add
- **THEN** the column closes, the topic is in the day and in view, and the field is empty the next time

#### Scenario: Add while offline
- **WHEN** the user taps Add while offline
- **THEN** the text is queued, the column closes and the queued entry is shown in the day

#### Scenario: New tab shortcut
- **WHEN** the user chooses the New tab's journal entry
- **THEN** Today opens with Quick Add open on the field

#### Scenario: Day with no file
- **WHEN** the user taps "Start a topic" or + on an empty day and adds text
- **THEN** the day's file is created with that topic

#### Scenario: Turned to 1024 px or wider
- **WHEN** the window becomes 1024 px wide while Quick Add is open
- **THEN** the field under the day header holds the same text

## MODIFIED Requirements

### Requirement: Today screen
The system SHALL open on Today, showing the day's title, a compact day stepper (the previous day, Today and the next day, the days labelled with a short weekday and the day of the month, Today highlighted when the shown day is today), a calendar button that opens the native date picker (no visible date input), the entry's topics with their tags and text, and an "Add to today…" composer reachable in one tap. On a touch device below 1024 px it is a round + button above the tab bar ("Quick Add on a touch device"); with a mouse it is a field pinned just above the tab bar where the tab bar shows; from 1024 px it is a field under the day header. In the composer the first line is the topic's heading and further lines its body; Enter adds and Shift+Enter starts a new line, except on a touch device, where Return starts a new line and Add sends. (Day header and composer changed by Mason's decision on 2026-12-16; the + button by his approval of the hybrid Quick Add prototype on 2026-12-25.)

#### Scenario: Existing entry
- **WHEN** today's file exists with several topics
- **THEN** each topic heading is shown with its tag chips and body, in file order

#### Scenario: Time to first keystroke
- **WHEN** the app opens and the user taps the "Add to today…" composer, on a phone its + button
- **THEN** it has focus with the keyboard open, within two taps from launch

#### Scenario: Another day's composer
- **WHEN** the shown day is not today
- **THEN** the composer reads "Add to <short date>…" (the + button is named "Add to <short date>") and adds to the day shown

#### Scenario: Composer look (C12)
- **WHEN** Today shows the "Add to today…" field with a mouse or from 1024 px
- **THEN** its field is on the raised surface with a 1px `--border` outline, a pill (`--radius-pill`) while it is one row and the card radius (`--radius-lg`) while it is taller (focused or holding a new line), with the placeholder in the UI face; where it is pinned above the tab bar a 1px `--border` rule separates it from the day; and Add stays a separate 44px round button on the raised surface with a 1px `--border` outline and its plus in the accent, where the design draws a round "*" button instead (the "*" button is not added; Add and the per-heading pencil and plus are Mason's decisions, C09)

### Requirement: Add a topic
The system SHALL add a topic as a new top-level `* <heading>` at the end of the file with optional body text beneath, creating the file when it does not exist. On a touch device, Quick Add SHALL offer the editor's formatting toolbar (link, list item, TODO, tag) directly above the on-screen keyboard (below 1024 px for as long as it is open, from 1024 px while the field has focus), acting on the field's text with its first line as the heading.

#### Scenario: Append at the end
- **WHEN** the user adds the topic `Another topic` to an entry that has two topics
- **THEN** `* Another topic` is the last heading in the file and earlier text is unchanged

#### Scenario: Toolbar in Quick Add
- **WHEN** Quick Add is open on a phone with the keyboard up
- **THEN** a toolbar named "Formatting" with Insert link, List item, Toggle TODO and Add tag sits directly above the keyboard without covering the field, and Toggle TODO on `Buy milk` makes the field `TODO Buy milk`
