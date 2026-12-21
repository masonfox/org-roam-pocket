# Spec Delta

## MODIFIED Requirements

### Requirement: Phone navigation
The system SHALL show a bottom tab bar of Today, Find, New, Tasks and More on phones, 56px tall plus the safe-area inset, with the "Add to today…" composer pinned above it on Today. The tabs SHALL share the width equally, each at least 44px by 44px with its label whole, down to 320px. Tasks SHALL open the Tasks area (`tasks`) and use its own icon, a check in a circle drawn with the same stroke as the other tab icons. There SHALL be no Recent tab: recent notes are Find's default list (`search`), and a link or bookmark to `#/recent` SHALL open Find. Phone screens SHALL have no title bar. (C01, 2026-12-17; Recent tab, 2026-12-20, t_d33df9c8, replaced by Tasks, 2026-12-20.)

#### Scenario: Notch and home indicator
- **WHEN** the app runs full-screen on a notched iPhone
- **THEN** no control is hidden under the notch or home indicator

#### Scenario: No phone title bar (C01)
- **WHEN** any screen is shown at 390px
- **THEN** no titled bar sits above the content; the eyebrow and the display title name the screen, and the status indicator is on the eyebrow row
- **AND** the indicator stays in the screen's header below 1024px, as `batch10-decision.md:27-28` records

#### Scenario: Five tabs fit a small phone
- **WHEN** the tab bar is shown at 320px, 375px or 390px
- **THEN** Today, Find, New, Tasks and More are five equal-width tabs, each at least 44px by 44px, with no label clipped and no sideways scroll

#### Scenario: Recent tab lists what the sidebar lists
- **WHEN** the user wants a recently opened note on a phone
- **THEN** there is no Recent tab (it was replaced by Tasks); Find's default list shows the same note titles, in the same order, as the sidebar's Recent list (`search`, "Recent notes by default")

#### Scenario: Tasks takes the fourth slot
- **WHEN** the tab bar is shown on a phone
- **THEN** the tabs read, in order, Today, Find, New, Tasks, More, and there is no Recent tab

#### Scenario: Tasks tab opens Tasks
- **WHEN** the user taps Tasks
- **THEN** the Tasks screen opens with the Tasks tab marked current

#### Scenario: Old Recent link
- **WHEN** the app is opened at `#/recent`
- **THEN** Find opens with its default list

### Requirement: Wide navigation
The system SHALL replace the tab bar with a left sidebar at 1024px and above, holding Today, Find, New note, Tasks, More, a Recent list and the sync status, and SHALL leave room for additional sidebar entries. The sidebar SHALL NOT list a Recent area link, because it shows the Recent list itself; the list SHALL stay as it is.

#### Scenario: Add an area later
- **WHEN** a new top-level area is added in a later change
- **THEN** it appears as one more tab or sidebar entry without altering existing screens

#### Scenario: Sidebar (C37)
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar is titled "Notes", then a pill search field ("Search notes…") that opens Find with its field focused (on Find it focuses that field), then the areas with the current one on a sunken pill (More stays, `decision.md:96`; a note screen marks no area, `decision.md:119`), then Recent as one-line titles in the muted UI face with no type label, and at the bottom the sync status, reading "● All changes saved" when idle and the status vocabulary's labels otherwise (Saving, N queued, Conflict, Not synced), with Conflict, Not synced and N queued still opening their views
- **AND** a note screen has no top bar (no "‹ Back" bar with a rule): the sidebar and the browser's Back lead away from it; other screens keep their header with the screen title, and a detail screen its Back. Below 1024px nothing changes

#### Scenario: Sidebar unchanged by the Recent tab
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar has no Recent area link and its Recent list is as before; removing the phone's Recent tab changes nothing here

#### Scenario: Sidebar gains Tasks
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar's area links are Today, Find, New note, Tasks and More, in that order, and its Recent list is as before

### Requirement: Empty states
The system SHALL use one empty-state component with a plain sentence of why and the next useful action, for Today, Find, Tasks, MOC lists and Linked-from.

#### Scenario: Empty MOC
- **WHEN** a MOC has no entries
- **THEN** the empty state says the map has no notes yet and offers "Add a note to this map"

#### Scenario: Empty Tasks
- **WHEN** no note has any task
- **THEN** the empty state says there are no tasks yet and shows how a TODO heading gets there (`tasks`, "Empty states")
