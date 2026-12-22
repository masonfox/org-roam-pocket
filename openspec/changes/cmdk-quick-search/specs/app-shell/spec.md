## MODIFIED Requirements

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

## ADDED Requirements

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
