## MODIFIED Requirements

### Requirement: Today screen
The system SHALL open on Today, showing the day's title, a compact day stepper (the previous day, Today and the next day, the days labelled with a short weekday and the day of the month, Today highlighted when the shown day is today), a calendar button that opens the native date picker (no visible date input), the entry's topics with their tags and text, and an "Add to today…" composer reachable in one tap: pinned just above the tab bar where the tab bar shows, and under the day header otherwise. In the composer the first line is the topic's heading and further lines its body; Enter adds and Shift+Enter starts a new line. (Day header and composer changed by Mason's decision on 2026-12-16.)

#### Scenario: Existing entry
- **WHEN** today's file exists with several topics
- **THEN** each topic heading is shown with its tag chips and body, in file order

#### Scenario: Time to first keystroke
- **WHEN** the app opens and the user taps the "Add to today…" composer
- **THEN** it has focus with the keyboard open, within two taps from launch

#### Scenario: Another day's composer
- **WHEN** the shown day is not today
- **THEN** the composer reads "Add to <short date>…" and adds to the day shown

#### Scenario: Composer look (C12)
- **WHEN** Today shows the "Add to today…" composer
- **THEN** one raised pill with a 1px `--border` outline holds the text, with the placeholder in the UI face, and the send button (an arrow in a 32px disc inside a 44px target), filled with the accent only while there is text; where it is pinned above the tab bar a 1px `--border` rule separates it from the day

#### Scenario: Same box resting and focused
- **WHEN** the composer takes or loses the focus
- **THEN** its size, position and radius do not change, only its border colour

#### Scenario: Height follows the text
- **WHEN** the text wraps or gains lines
- **THEN** the field grows from one row to at most six and then scrolls inside itself

### Requirement: Edit a heading in place
The system SHALL show an edit control on every heading of the day shown on Today, at any depth, that turns that heading's section into an editable block on Today, in the section's place, at its indent and in its type, with the heading's stars in the margin and a rule at its left as the only chrome. A section SHALL be the heading line and its own body, up to its first child heading or the next heading of the same or a higher level; children SHALL keep their own edit controls. The field SHALL show the section's raw org text. Saving SHALL be the note save of the whole file, with the edited section spliced into the text loaded at its revision, sent with that revision as its base: every byte outside the section SHALL stay unchanged, and the save SHALL behave as the editor's does (drafts kept on the device, Not synced, a conflict keeping the draft and committing nothing, overlapping edits never joined). Cancel SHALL discard the field's changes. The section field and the note editor SHALL share one draft per note: a draft from either SHALL open in the other and SHALL never be silently overwritten. Only one section SHALL be open at a time, and adding to that day SHALL wait until it closes. On a phone Cancel and Save SHALL sit at the end of the same bar as the formatting toolbar, fixed to the bottom of the visible screen (on the keyboard when it is up, on the tab bar when it is not), with Save furthest right. On a wide screen they SHALL follow the text. (Added by Mason's decision on 2026-12-16; placement by his decision on 2026-12-22, replacing 2026-12-19's.)

#### Scenario: Edit one section
- **WHEN** the user edits the section of `* Market` on Today and saves
- **THEN** one commit changes only that section's bytes, and Today shows the saved text

#### Scenario: Section with children
- **WHEN** the user opens the edit control of a topic that has subheadings
- **THEN** the field holds the topic's heading line and its own text only, and each subheading keeps its own edit control

#### Scenario: Same section changed elsewhere
- **WHEN** the section was changed elsewhere after Today loaded it and the user saves overlapping changes
- **THEN** the conflict is shown, the draft is kept and nothing is committed

#### Scenario: Unsaved section after a reload
- **WHEN** a section's changes could not be sent and the app is reloaded
- **THEN** Today opens that section's field again with the unsaved changes, and the note editor shows the same draft

#### Scenario: Save and Cancel reachable with the keyboard open
- **WHEN** a section field with long text is open on a phone with the keyboard up
- **THEN** the toolbar, Cancel and Save are fully visible in one bar on the keyboard, Save rightmost, and the page scrolls so the cursor line stays above the bar

#### Scenario: Edited in place
- **WHEN** the edit control is tapped, and then the field takes or loses the focus
- **THEN** the heading text and its stars stay where the read view had them, and the field's size and indent do not change with focus

#### Scenario: Landscape
- **WHEN** the phone is held wide but short (landscape) with the keyboard up
- **THEN** the same one-row bar sits on the keyboard with the toolbar left and Cancel and Save right
