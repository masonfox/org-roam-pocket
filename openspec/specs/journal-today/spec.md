# journal-today Specification

## Purpose

Defines Today: opening or creating a day's journal entry with the correct date ID and title, adding topics quickly, and moving between days. Reaching an add-a-line state in one or two taps is the app's top-ranked principle.

## Requirements

### Requirement: Journal file shape
The system SHALL store a day's journal at `journal/<YYYY-MM-DD>.org` with a file-level drawer whose ID is the date (`:ID:       2026-12-13`), `#+title: <title>`, `#+filetags: :journal:daily:`, a blank line, then the entry's topics as `* ` headings.

#### Scenario: New journal file text
- **WHEN** the first topic `Sample topic` is added on 2026-12-13
- **THEN** the file `journal/2026-12-13.org` contains the drawer with `:ID:       2026-12-13`, `#+title: December, 13 2026 (Sun)`, `#+filetags: :journal:daily:`, a blank line and `* Sample topic`

### Requirement: Journal title format
The system SHALL format the journal title as the English month name, a comma, a two-digit day, the four-digit year and the abbreviated weekday in parentheses, e.g. `December, 13 2026 (Sun)`, and SHALL NOT remove the comma.

#### Scenario: Single-digit day
- **WHEN** the date is 2026-12-05
- **THEN** the title is `December, 05 2026 (Sat)`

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
- **THEN** its field is on the raised surface with a 1px `--border` outline, a pill (`--radius-pill`) while it is one row and the card radius (`--radius-lg`) while it is taller (focused or holding a new line), with the placeholder in the UI face; where it is pinned above the tab bar a 1px `--border` rule separates it from the day; and Add stays a separate 44px round button on the raised surface with a 1px `--border` outline and its plus in the accent, where the design draws a round "*" button instead (the "*" button is not added; Add and the per-heading pencil and plus are Mason's decisions, C09)

### Requirement: Empty day
The system SHALL show, for a day with no file, an icon, the heading "Nothing written today yet" (or "Nothing written on this day yet" for another day), and the actions "Start a topic" and "Open yesterday". It SHALL NOT show a note describing the file, ID or title the first line creates.

#### Scenario: No entry yet
- **WHEN** today's file does not exist
- **THEN** the empty state is shown and no file is created until the user adds text

#### Scenario: No first-line description
- **WHEN** the empty day is shown
- **THEN** no text naming `journal/<date>.org`, the day's ID or its title appears in it

### Requirement: Add a topic
The system SHALL add a topic as a new top-level `* <heading>` at the end of the file with optional body text beneath, creating the file when it does not exist. On a touch device, the Quick Add field SHALL offer the editor's formatting toolbar (link, list item, TODO, tag) fixed above the on-screen keyboard while the field has focus, acting on the field's text with its first line as the heading.

#### Scenario: Append at the end
- **WHEN** the user adds the topic `Another topic` to an entry that has two topics
- **THEN** `* Another topic` is the last heading in the file and earlier text is unchanged

#### Scenario: Toolbar in Quick Add
- **WHEN** the Quick Add field has focus on a phone with the keyboard up
- **THEN** a toolbar named "Formatting" with Insert link, List item, Toggle TODO and Add tag sits directly above the keyboard without covering the field, and Toggle TODO on `Buy milk` makes the field `TODO Buy milk`

### Requirement: Add under an existing topic
The system SHALL let the user add a subtopic under an existing heading: a child heading one level below it (`** ` under a `* ` topic, `*** ` under a `** ` one), whose text is the first typed line, with any further lines as its body. It SHALL be inserted at the end of the heading's subtree, after its last descendant and before the next heading of the same or a higher level, so existing children keep their order and the new one comes last; every other byte of the file SHALL stay unchanged. (Changed by Mason's decision on 2026-12-16; it replaces "appended at the end of that topic's body".) On a touch device, the subtopic field SHALL offer the same formatting toolbar as Quick Add, fixed above the keyboard while the field has focus.

#### Scenario: Append to a topic
- **WHEN** the user adds `Test` under the first of two `* ` topics
- **THEN** `** Test` appears after that topic's last line (its body and any subheadings) and before the second heading

#### Scenario: Add under any heading
- **WHEN** the user taps the add control of a `** ` heading that has a `*** ` child (Mason's decision on 2026-12-16: every heading at every level has one, next to its edit control)
- **THEN** the composer opens where the new heading will land, indented one level deeper with its stars in the margin, and adding writes a `*** ` heading after that heading's last descendant

#### Scenario: Subtopic with text
- **WHEN** the user types `Frost cloth` and, on the next line, `Over everything at dusk.` under a topic that already has subheadings
- **THEN** `** Frost cloth` follows the topic's last subheading's content, with `Over everything at dusk.` on the line below it

#### Scenario: Toolbar in the subtopic field
- **WHEN** the subtopic field has focus on a phone with the keyboard up
- **THEN** the same toolbar sits above the keyboard, the field and its Add and Cancel stay reachable by scrolling, and List item on the first line starts a body line `- ` under it

### Requirement: Edit a heading in place
The system SHALL show an edit control on every heading of the day shown on Today, at any depth, that turns that heading's section into an editable field on Today. A section SHALL be the heading line and its own body, up to its first child heading or the next heading of the same or a higher level; children SHALL keep their own edit controls. The field SHALL show the section's raw org text. Saving SHALL be the note save of the whole file, with the edited section spliced into the text loaded at its revision, sent with that revision as its base: every byte outside the section SHALL stay unchanged, and the save SHALL behave as the editor's does (drafts kept on the device, Not synced, a conflict keeping the draft and committing nothing, overlapping edits never joined). Cancel SHALL discard the field's changes. The section field and the note editor SHALL share one draft per note: a draft from either SHALL open in the other and SHALL never be silently overwritten. Only one section SHALL be open at a time, and adding to that day SHALL wait until it closes. Save and Cancel SHALL share one row below the toolbar, right-aligned with Save, the primary action, furthest right and Cancel immediately to its left, and SHALL stay fully visible and tappable with the on-screen keyboard open. (Added by Mason's decision on 2026-12-16; placement by his decision on 2026-12-19.)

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
- **WHEN** a section field is open on a phone with the keyboard up, with the browser's form bar above it or without (an installed app)
- **THEN** the text, the toolbar, Cancel and Save are all fully visible above the keyboard and the form bar, Save is the rightmost action, and a long text scrolls inside the field while the toolbar and both buttons stay put

#### Scenario: Landscape
- **WHEN** the phone is held wide but short (landscape) with the keyboard up
- **THEN** the toolbar sits on the left and Cancel and Save on the right of one footer row, still above the keyboard

### Requirement: Date picker and day stepping
The system SHALL let the user step to the previous or next day and pick any date, showing the empty state for dates without a file.

#### Scenario: Pick a past date
- **WHEN** the user picks 2026-11-21 which has a file
- **THEN** that day's entry opens in Read mode with its title

### Requirement: Date source
The system SHALL decide "today" from the device's local date at the moment of the action, and SHALL use the date a queued entry was captured on, not the date it syncs.

#### Scenario: Written offline before midnight, synced after
- **WHEN** text is queued at 23:50 and synced at 00:10 the next day
- **THEN** it is added to the earlier day's file

### Requirement: Journal link target
The system SHALL treat the date as the node ID so links to a day are written as `[[id:<YYYY-MM-DD>][<journal title>]]`.

#### Scenario: Link to yesterday
- **WHEN** the picker inserts yesterday's entry
- **THEN** the link ID is yesterday's date in `YYYY-MM-DD` form

### Requirement: Existing duplicate IDs
The system SHALL, when a journal file's ID does not equal its date, leave it unchanged and show it normally, since the Emacs hook repairs it on its next save.

#### Scenario: UUID-ID journal file
- **WHEN** a journal file has a UUID ID instead of its date
- **THEN** the app displays it without rewriting the ID

### Requirement: Departures from the design on Today
The system SHALL keep the shipped Today behaviour in each scenario below where it departs from the design document. Each scenario names the finding (see `conformance-decisions.md`), the design page it supersedes, the reason and the decision that records it.

#### Scenario: Eyebrow names the day (C06, supersedes design p01)
- **WHEN** Today shows the current day
- **THEN** the eyebrow reads `TODAY`, and `JOURNAL` on any other day, where the design uses one journal label on every day
- **AND** the reason is that the label says whether the shown day is today, set when it moved above the title row; decision `batch9-decision.md:155-156`

#### Scenario: Segmented day stepper (C07, supersedes design p01, p02 and p19)
- **WHEN** the day header is shown
- **THEN** the day stepper is a segmented control (previous day, Today, next day) with 44px items, followed by the calendar button and, when the day has a journal file, a quiet "Open as note" (an icon below 640px), where the design draws an inline text stepper with only Today on a pill
- **AND** the reason is Mason's day header decision of 2026-12-16 (touch targets, one row at 390px); decisions `batch9-decision.md:260-266` and `batch9-decision.md:459` (Q122)

#### Scenario: Edit and add controls on every heading (C09, supersedes design p01)
- **WHEN** a day with headings at several levels is shown
- **THEN** every heading has a quiet edit pencil and a quiet add plus, each a 44px target, where the design draws one add action per top-level topic
- **AND** the reason is Mason's decision of 2026-12-16 that any heading can be edited in place or added under; decisions `batch9-decision.md:249-259` and the "Edit a heading in place" requirement above

#### Scenario: Heading hierarchy (C10, supersedes the earlier panel of design p18 and p19)
- **WHEN** a day or a note with `*`, `**` and `***` headings is shown
- **THEN** the headings follow the hierarchy proposed on design p18 and p19 (sizes, spacing and indent from the `--org-*` tokens, stars in the margin), on Today and in the read view alike
- **AND** the reason is Mason's heading hierarchy design task of 2026-12-16, which replaced the earlier heading style; decision `batch9-decision.md:218-234`

#### Scenario: Recently edited under the day (C11, supersedes design p01 and p02)
- **WHEN** Today shows any day, with or without recently opened notes
- **THEN** no "Recently edited" list is shown on Today at any screen width
- **AND** the reason is Mason's decision of 2026-12-20 (card t_d33df9c8): on desktop it duplicated the sidebar's Recent list, and phones list recent notes as Find's default list (`search`, "Recent notes by default"; the short-lived Recent tab was replaced by Tasks, `app-shell`, "Phone navigation")

### Requirement: Date picker on touch devices
The system SHALL open the device's date picker when the user taps the "Pick a date" control on a phone or tablet (iOS Safari and Android Chrome), without depending on `showPicker()`, which some browsers provide but do not honour for date inputs.

#### Scenario: Tap on an iPhone
- **WHEN** the user taps "Pick a date" on Today in iOS Safari
- **THEN** the tap lands on the native date input and the iOS date picker opens

#### Scenario: Pick a day without a file
- **WHEN** the user picks 2026-11-20, which has no journal file
- **THEN** the app shows `#/today/2026-11-20` with the empty state, and `journal/2026-11-20.org` is created only when the first text is added
