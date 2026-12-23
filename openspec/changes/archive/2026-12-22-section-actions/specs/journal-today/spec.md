## ADDED Requirements

### Requirement: Section actions menu
Every heading of the day shown on Today, at any depth, SHALL have two 44px ghost buttons: the edit pencil, unchanged, and a `⋯` button that replaces the add-under control. `⋯` SHALL open Add under, Move up, Move down and Delete. It SHALL be a bottom sheet on a phone (a coarse pointer or a narrow width) and the app's overflow menu on desktop. Add under SHALL behave as "Add under an existing topic" says.

#### Scenario: Open on a phone
- **WHEN** the user taps `⋯` on a heading on a phone
- **THEN** a bottom sheet names the heading and offers Add under, Move up, Move down and Delete

#### Scenario: Open on desktop
- **WHEN** the user presses `⋯` on a heading on a wide screen with a fine pointer
- **THEN** the same four actions open in a menu at the button

### Requirement: Delete a heading with its subtree
Delete SHALL remove the heading's whole subtree (from its line to the next heading of the same or a higher level, or the end of the file) in one save, with no confirm step unless "Confirm before deleting a note heading" applies. A toast SHALL name the heading and the number of subtopics removed with them, with Undo. Undo SHALL restore the exact bytes, and SHALL be refused with a toast when the file has changed since the delete.

#### Scenario: Delete with subtopics
- **WHEN** the user deletes a heading `Beds` that has one subheading
- **THEN** both are gone, no subheading is left under the previous heading, and the toast reads "Deleted “Beds” and 1 subtopic" with Undo

#### Scenario: Undo
- **WHEN** the user taps Undo and the file has not changed since the delete
- **THEN** the file is byte for byte what it was before

#### Scenario: Undo after a change
- **WHEN** the file changed after the delete and the user taps Undo
- **THEN** nothing is written and a toast says the delete could not be undone

### Requirement: Confirm before deleting a note heading
When the subtree holds any heading with its own `:ID:` (an org-roam node), Delete SHALL ask first. The dialog SHALL list the notes that link to those nodes, from the index's backlinks, and say that their links will stop working.

#### Scenario: Linked node in the subtree
- **WHEN** the user chooses Delete on a heading whose child has an `:ID:` that two notes link to
- **THEN** a dialog lists those two notes and says their links will stop working, and nothing is deleted until the user confirms

#### Scenario: No note links to it
- **WHEN** the subtree holds an `:ID:` that no note links to
- **THEN** the dialog still asks, and says no other notes link there

#### Scenario: Cancel
- **WHEN** the user cancels the dialog
- **THEN** nothing is written

### Requirement: Move a heading among its siblings
Move up and Move down SHALL reorder the heading's subtree only among its siblings: headings at the same level under the same parent, as org's M-up and M-down. A move SHALL NOT cross into another parent and SHALL NOT change any heading's level; promoting and demoting are out of scope. At the first or last sibling the action SHALL be disabled and SHALL say why.

#### Scenario: Move down
- **WHEN** the user moves a `** ` heading down past its next sibling
- **THEN** the two subtrees swap places, with their subheadings, and no level changes

#### Scenario: First sibling
- **WHEN** `⋯` is opened on the first heading under `Frost`
- **THEN** Move up is disabled and reads "First under “Frost”"

#### Scenario: Last at the top level
- **WHEN** `⋯` is opened on the last top-level heading
- **THEN** Move down is disabled and reads "Last at the top level"

### Requirement: Move mode
Choosing Move up or Move down SHALL move the heading one place and enter move mode: the heading's two buttons become up and down arrows, its subtree is highlighted, other rows' controls are disabled, and a docked bar shows Cancel and Done. Done SHALL write one save (one commit), however many steps were taken. Cancel, or leaving the screen, SHALL write nothing.

#### Scenario: Several steps, one save
- **WHEN** the user moves a heading down twice and presses Done
- **THEN** one commit holds the heading two places down

#### Scenario: Cancel
- **WHEN** the user presses Cancel, or leaves the screen, in move mode
- **THEN** nothing is written and the day shows the order it had

### Requirement: Section actions offline
While the device is offline, Move up, Move down and Delete SHALL be disabled with the reason "Offline". Add under SHALL keep its offline behaviour on Today (the subtopic is queued).

#### Scenario: Offline menu
- **WHEN** `⋯` is opened offline on Today
- **THEN** Move up, Move down and Delete are disabled with "Offline", and Add under works as before

### Requirement: Section actions by keyboard
On desktop, Alt+Up and Alt+Down with focus on a heading's pencil or `⋯` SHALL enter move mode and step the heading. In move mode they SHALL keep stepping it, Enter SHALL be Done and Escape SHALL be Cancel.

#### Scenario: Keyboard move
- **WHEN** focus is on a heading's pencil and the user presses Alt+Down twice and then Enter
- **THEN** the heading is saved two places down in one save

### Requirement: Subtree changes are byte exact
A delete or a move SHALL leave every byte outside the affected subtrees unchanged, keep each subtree's blank lines and property drawers with it as org does, and leave the preamble and file keywords before the first heading untouched. A subtree that ended the file without a line break SHALL get one when it moves away from the end.

#### Scenario: Last heading without a final line break
- **WHEN** the last heading of a file with no final line break moves up
- **THEN** it and the heading it passed are on separate lines, as Emacs writes them

## MODIFIED Requirements

### Requirement: Add under an existing topic
The system SHALL let the user add a subtopic under an existing heading: a child heading one level below it (`** ` under a `* ` topic, `*** ` under a `** ` one), whose text is the first typed line, with any further lines as its body. It SHALL be inserted at the end of the heading's subtree, after its last descendant and before the next heading of the same or a higher level, so existing children keep their order and the new one comes last; every other byte of the file SHALL stay unchanged. (Changed by Mason's decision on 2026-12-16; it replaces "appended at the end of that topic's body".) The composer SHALL be one block with no box of its own: the field's bare text where the new heading will land, the new heading's stars in the margin and a rule at its left, as a section edited in place. Focus SHALL change no size or indent; the field's height SHALL follow its text, up to six lines. On a touch device, Cancel and Add SHALL sit at the end of the same bar as the formatting toolbar (as a section field's Cancel and Save), shown for as long as the composer is open: on the keyboard when it is up, on the tab bar when it is not; on a phone the Quick Add composer SHALL be hidden meanwhile. Elsewhere Cancel and Add SHALL follow the field.

#### Scenario: Append to a topic
- **WHEN** the user adds `Test` under the first of two `* ` topics
- **THEN** `** Test` appears after that topic's last line (its body and any subheadings) and before the second heading

#### Scenario: Add under any heading
- **WHEN** the user chooses "Add under" from the `⋯` menu of a `** ` heading that has a `*** ` child (Mason's decision on 2026-12-16: every heading at every level can be added under; on 2026-12-22 the control moved into the menu)
- **THEN** the composer opens where the new heading will land, indented one level deeper with its stars in the margin, and adding writes a `*** ` heading after that heading's last descendant

#### Scenario: Subtopic with text
- **WHEN** the user types `Frost cloth` and, on the next line, `Over everything at dusk.` under a topic that already has subheadings
- **THEN** `** Frost cloth` follows the topic's last subheading's content, with `Over everything at dusk.` on the line below it

#### Scenario: Toolbar in the subtopic field
- **WHEN** the subtopic composer is open on a phone with the keyboard up, however long its text
- **THEN** the toolbar, Cancel and Add are in one bar directly above the keyboard, the field ends above the bar, and List item on the first line starts a body line `- ` under it

#### Scenario: Same box resting and focused
- **WHEN** the subtopic field takes or loses the focus
- **THEN** its size and position do not change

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
- **THEN** every heading has a quiet edit pencil and a quiet `⋯`, each a 44px target, with "Add under" in the `⋯` menu, where the design draws one add action per top-level topic
- **AND** the reason is Mason's decision of 2026-12-16 that any heading can be edited in place or added under; decisions `batch9-decision.md:249-259`, the "Edit a heading in place" requirement above and, for the `⋯`, Mason's approval of the section actions design on 2026-12-22

#### Scenario: Heading hierarchy (C10, supersedes the earlier panel of design p18 and p19)
- **WHEN** a day or a note with `*`, `**` and `***` headings is shown
- **THEN** the headings follow the hierarchy proposed on design p18 and p19 (sizes, spacing and indent from the `--org-*` tokens, stars in the margin), on Today and in the read view alike
- **AND** the reason is Mason's heading hierarchy design task of 2026-12-16, which replaced the earlier heading style; decision `batch9-decision.md:218-234`

#### Scenario: Recently edited under the day (C11, supersedes design p01 and p02)
- **WHEN** Today shows any day, with or without recently opened notes
- **THEN** no "Recently edited" list is shown on Today at any screen width
- **AND** the reason is Mason's decision of 2026-12-20 (card t_d33df9c8): on desktop it duplicated the sidebar's Recent list, and phones list recent notes as Find's default list (`search`, "Recent notes by default"; the short-lived Recent tab was replaced by Tasks, `app-shell`, "Phone navigation")
