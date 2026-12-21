# app-shell Specification

## Purpose

Defines the navigation shell on phone and desktop, the More tab, shared empty and error states, and installability, with room for later areas such as tasks and agenda without a redesign.

## Requirements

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
The system SHALL replace the tab bar with a left sidebar at 1024px and above, holding a search field, Today, New note, Tasks, Settings, a Recent list and the sync status, and SHALL leave room for additional sidebar entries. Find SHALL NOT be a sidebar entry: the search field takes its place and opens the quick search (`search`, "Quick search"). The tab bar SHALL keep Find. The sidebar SHALL NOT list a Recent area link, because it shows the Recent list itself; the list SHALL stay as it is.

#### Scenario: Add an area later
- **WHEN** a new top-level area is added in a later change
- **THEN** it appears as one more tab or sidebar entry without altering existing screens

#### Scenario: Sidebar (C37)
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar is titled "Notes" (or the title set on Settings), then a pill search field (a button reading "Search notes…" with the shortcut at its right, ⌘K on Apple platforms and Ctrl K elsewhere) that opens the quick search over the current page, then the areas with the current one on a sunken pill (Settings stays, `decision.md:96`; a note screen marks no area, `decision.md:119`), then Recent as one-line titles in the muted UI face with no type label, and at the bottom the sync status, reading "● All changes saved" when idle and the status vocabulary's labels otherwise (Saving, N queued, Conflict, Not synced), with Conflict, Not synced and N queued still opening their views
- **AND** a note screen has no top bar (no "‹ Back" bar with a rule): the sidebar and the browser's Back lead away from it; other screens keep their header with the screen title, and a detail screen its Back. Below 1024px nothing changes

#### Scenario: Sidebar unchanged by the Recent tab
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar has no Recent area link and its Recent list is as before; removing the phone's Recent tab changes nothing here

#### Scenario: Sidebar gains Tasks
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar's area links are Today, New note, Tasks and Settings, in that order (Find is the search field above them), and its Recent list is as before

#### Scenario: Tab bar keeps Find
- **WHEN** the tab bar is shown below 1024px
- **THEN** it reads Today, Find, New, Tasks, Settings, as before

### Requirement: Search shortcut
The system SHALL open the quick search with Cmd-K or Ctrl-K, or with `/`, at 1024px and above, when focus is not in an editable field (an input, textarea, select or contenteditable such as the note editor) and no other dialog is open, and SHALL NOT act on the key under any other modifier or while an input method is composing. In the note editor Mod-k SHALL stay Insert link and SHALL never be taken. At 768 to 1023px the same keys SHALL go to Find and focus its field (on Find, focus the field), with no box. Below 768px they SHALL do nothing. Tapping the Find tab while already on Find SHALL focus Find's field. The sidebar's search field SHALL work with the mouse while editing.

#### Scenario: Shortcut opens the box
- **WHEN** the app is at 1280px and the user presses Cmd-K, Ctrl-K or `/` with focus on the page
- **THEN** the quick search opens, and the slash is not typed into its field

#### Scenario: Editable field keeps the key
- **WHEN** focus is in Find's field or in the note editor and the user presses Cmd-K or `/`
- **THEN** no box opens and the key is not prevented (in the editor, Cmd-K opens Insert link)

#### Scenario: Another dialog is open
- **WHEN** a sheet or dialog is open and the user presses Cmd-K
- **THEN** the quick search does not open

#### Scenario: Tablet width goes to Find
- **WHEN** the app is at 800px and the user presses Cmd-K or `/`
- **THEN** Find opens (or, on Find, keeps its place) with its field focused and no box appears

#### Scenario: Phone width does nothing
- **WHEN** the app is at 390px and the user presses Cmd-K or `/`
- **THEN** nothing happens

#### Scenario: Find tab while on Find
- **WHEN** the user is on Find and taps the Find tab
- **THEN** Find's field takes focus and the address stays `#/find`

### Requirement: Read and Edit are one surface
The system SHALL present Read and Edit as a toggle on one note screen rather than separate screens, keeping scroll position when toggling.

#### Scenario: Toggle keeps place
- **WHEN** the user scrolls halfway down a note and toggles to Edit
- **THEN** the editor shows the same region of text

### Requirement: More tab
The system SHALL provide a More tab with the theme settings, sync status and details, and app information. The theme settings SHALL be an Appearance control (System, Light, Dark) and a Theme grid of family tiles. Each tile SHALL preview the half currently in effect, using that theme's real tokens, and the selected tile SHALL be marked by a checkmark and an outline, not by color alone. Sepia's tile SHALL be labelled "Sepia (light only)" and SHALL preview pocket Dark while Dark is in effect.

#### Scenario: Sync details
- **WHEN** the user opens sync details
- **THEN** it shows the current status, last successful sync time, short revision of the local and remote head, queued count, last error text if any, and a "Sync now" action

#### Scenario: Theme from More
- **WHEN** the user changes Appearance or taps a family tile in More
- **THEN** the change applies immediately

#### Scenario: Tile previews follow Appearance
- **WHEN** Appearance is Dark
- **THEN** every tile previews its dark half, and the Sepia tile previews pocket Dark

#### Scenario: Picker is operable
- **WHEN** the user navigates the family tiles with the keyboard or a screen reader
- **THEN** they are one radio group with a name and a checked state per tile, and each tile's hit area is at least 44px by 44px

#### Scenario: Narrow phone
- **WHEN** the viewport is phone width
- **THEN** the tiles wrap into rows with no horizontal scroll and every label stays visible

### Requirement: Error state on a screen
The system SHALL show an error as an in-screen state with a plain sentence and a next action, not only a toast, for a failed note load, a failed push (Not synced) and an unreachable server.

#### Scenario: Server unreachable
- **WHEN** the API cannot be reached and the note is not cached
- **THEN** the screen shows "Can't reach the server" with Retry and a link to cached notes

#### Scenario: Not synced detail
- **WHEN** the status chip shows Not synced and is tapped
- **THEN** the detail screen explains the cause, lists unpushed files and offers Retry now

### Requirement: Empty states
The system SHALL use one empty-state component with a plain sentence of why and the next useful action, for Today, Find, Tasks, MOC lists and Linked-from.

#### Scenario: Empty MOC
- **WHEN** a MOC has no entries
- **THEN** the empty state says the map has no notes yet and offers "Add a note to this map"

#### Scenario: Empty Tasks
- **WHEN** no note has any task
- **THEN** the empty state says there are no tasks yet and shows how a TODO heading gets there (`tasks`, "Empty states")

### Requirement: Installable PWA
The system SHALL ship a web app manifest, icons, a service worker and a standalone display mode so it installs to the iOS home screen and desktop.

#### Scenario: Add to Home Screen
- **WHEN** the user adds the app to the iOS home screen
- **THEN** it opens full-screen with its own icon and no browser chrome

### Requirement: Accessibility baseline
The system SHALL support dynamic type scaling to 200%, visible keyboard focus, labeled controls, and announce save state changes to screen readers.

#### Scenario: Status announced
- **WHEN** the status changes from Saving to Saved
- **THEN** assistive technology announces it politely once

### Requirement: Layout at three sizes
The system SHALL render usable layouts at 390px (phone), 820px (iPad portrait) and 1280px (desktop) for every screen in the MVP.

#### Scenario: iPad portrait
- **WHEN** a note is opened at 820px
- **THEN** the content is a single centered column with a readable line length and the tab bar remains

### Requirement: Build identity in More
The system SHALL show, in the More tab's app information, the release version of the running build and the short (7-character) commit it was built from, as `<version> (<commit>)`, and `<version> (dev)` when the build had no known commit. The values SHALL come from the build, never from text written in the app's source.

#### Scenario: Published build
- **WHEN** the user opens More on a build made from commit `abc1234…` at release version 0.1.3
- **THEN** the About section's Version row reads `0.1.3 (abc1234)`

#### Scenario: Build without a commit
- **WHEN** the app was built with no commit SHA given and no git checkout available
- **THEN** the Version row reads the release version followed by `(dev)`, and never `0.0.0`

#### Scenario: New deploy
- **WHEN** a new build is deployed and the user accepts the app's "new version" reload
- **THEN** the Version row shows the new build's version and commit
