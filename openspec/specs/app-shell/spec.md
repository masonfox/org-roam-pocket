# app-shell Specification

## Purpose

Defines the navigation shell on phone and desktop, the Settings tab, shared empty and error states, and installability, with room for later areas such as tasks and agenda without a redesign.

## Requirements

### Requirement: Phone navigation
The system SHALL show a bottom tab bar of Today, Find, New, Tasks and Settings on phones, 56px tall plus the safe-area inset, with the "Add to today…" composer pinned above it on Today. The tabs SHALL share the width equally, each at least 44px by 44px with its label whole, down to 320px. Tasks SHALL open the Tasks area (`tasks`) and use its own icon, a check in a circle drawn with the same stroke as the other tab icons. There SHALL be no Recent tab: recent notes are Find's default list (`search`), and a link or bookmark to `#/recent` SHALL open Find. Phone screens SHALL have no title bar. (C01, 2026-12-17; Recent tab, 2026-12-20, t_d33df9c8, replaced by Tasks, 2026-12-20.)

#### Scenario: Notch and home indicator
- **WHEN** the app runs full-screen on a notched iPhone
- **THEN** no control is hidden under the notch or home indicator

#### Scenario: No phone title bar (C01)
- **WHEN** any screen is shown at 390px
- **THEN** no titled bar sits above the content; the eyebrow and the display title name the screen, and the status indicator is on the eyebrow row
- **AND** the indicator stays in the screen's header below 1024px, as `batch10-decision.md:27-28` records

#### Scenario: Five tabs fit a small phone
- **WHEN** the tab bar is shown at 320px, 375px or 390px
- **THEN** Today, Find, New, Tasks and Settings are five equal-width tabs, each at least 44px by 44px, with no label clipped and no sideways scroll

#### Scenario: Recent tab lists what the sidebar lists
- **WHEN** the user wants a recently opened note on a phone
- **THEN** there is no Recent tab (it was replaced by Tasks); Find's default list shows the same note titles, in the same order, as the sidebar's Recent list (`search`, "Recent notes by default")

#### Scenario: Tasks takes the fourth slot
- **WHEN** the tab bar is shown on a phone
- **THEN** the tabs read, in order, Today, Find, New, Tasks, Settings, and there is no Recent tab

#### Scenario: Tasks tab opens Tasks
- **WHEN** the user taps Tasks
- **THEN** the Tasks screen opens with the Tasks tab marked current

#### Scenario: Old Recent link
- **WHEN** the app is opened at `#/recent`
- **THEN** Find opens with its default list

#### Scenario: Settings tab opens Settings
- **WHEN** the user taps Settings
- **THEN** the Settings screen opens with the Settings tab marked current, headed "Settings", and the tab's icon is a gear

#### Scenario: Old More link
- **WHEN** the app is opened at `#/more` (a bookmark or an installed app's link from when the tab was called More)
- **THEN** Settings opens and the address becomes `#/settings`, without a new history entry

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

### Requirement: Settings tab
The system SHALL provide a Settings tab (at `#/settings`; `#/more` SHALL open it) with the theme, sidebar title, sync, offline copy and app information. The theme settings SHALL be an Appearance control (System, Light, Dark) and a grid of family tiles, each previewing the half in effect with its real tokens; the selected tile SHALL have a checkmark and an outline, not color alone. Sepia's tile SHALL read "Sepia (light only)" and preview pocket Dark while Dark is in effect.

#### Scenario: Sync details
- **WHEN** the user opens sync details
- **THEN** it shows the current status, last successful sync time, short revision of the local and remote head, queued count, last error text if any, and a "Sync now" action

#### Scenario: Theme from More
- **WHEN** the user changes Appearance or taps a family tile in Settings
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

#### Scenario: Sidebar title from Settings
- **WHEN** the user edits the Sidebar title field in Settings
- **THEN** the change applies as the "Sidebar title setting" requirement states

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

### Requirement: Build identity in Settings
The system SHALL show, in the Settings tab's app information, the release version of the running build and the short (7-character) commit it was built from, as `<version> (<commit>)`, and `<version> (dev)` when the build had no known commit. The values SHALL come from the build, never from text written in the app's source.

#### Scenario: Published build
- **WHEN** the user opens Settings on a build made from commit `abc1234…` at release version 0.1.3
- **THEN** the About section's Version row reads `0.1.3 (abc1234)`

#### Scenario: Build without a commit
- **WHEN** the app was built with no commit SHA given and no git checkout available
- **THEN** the Version row reads the release version followed by `(dev)`, and never `0.0.0`

#### Scenario: New deploy
- **WHEN** a new build is deployed and the user accepts the app's "new version" reload
- **THEN** the Version row shows the new build's version and commit

### Requirement: Sidebar title setting
The system SHALL let the user set the title at the head of the sidebar (1024px and above) from a "Sidebar title" text field in the Settings tab. The title SHALL be kept by the server (a JSON settings file under the data directory, never in the notes repository; `GET` and `PUT /api/settings`), so every device shows the same one. The server SHALL apply the same rules as the app, SHALL accept only a string or null, and SHALL work while writes to the notes repository are disabled. Each device SHALL keep a copy of the last title it knew so its first paint shows it with no wait and it still shows offline; the server's value SHALL win whenever the app reads it (on open, when back online, and on returning to the app). Unset, or a blank or whitespace-only value, SHALL mean "Notes", so the default title is the notes and never the app's name. A saved title SHALL be trimmed and kept to at most 40 characters, SHALL be drawn as plain text (markup is shown, never parsed), and SHALL wrap inside the sidebar rather than overflow it. The field SHALL save on blur or Enter, SHALL have a Reset action that restores "Notes", and the sidebar SHALL show a change at once, without a reload, and on first paint after a reload. There SHALL be no editing in the sidebar itself.

#### Scenario: Set a title
- **WHEN** the user types a title in Settings > Sidebar title and leaves the field or presses Enter
- **THEN** the sidebar's title is that text at once, and it is still that text after a reload

#### Scenario: Blank resets
- **WHEN** the user saves the field empty or with only spaces, or taps Reset
- **THEN** the title is "Notes" and no title is stored

#### Scenario: Trimmed and capped
- **WHEN** the saved value has spaces around it or is longer than 40 characters
- **THEN** the sidebar shows it trimmed and cut to 40 characters, and a long title wraps within the sidebar's width

#### Scenario: Plain text
- **WHEN** the title contains markup such as `<b>x</b>`
- **THEN** the sidebar shows those characters as text and renders no element from them

#### Scenario: Shared across devices
- **WHEN** a title is set in one browser and the app is then opened in another browser or device with nothing stored
- **THEN** the sidebar there shows the same title (as soon as the app has read it from the server)

#### Scenario: Offline
- **WHEN** the device has no connection
- **THEN** the sidebar still shows the last title this device knew, and the Sidebar title field and Reset are disabled with "Connect to change"; no change is queued for later

#### Scenario: Server does not take it
- **WHEN** a save is refused or cannot reach the server
- **THEN** the previous title returns, with a short message saying nothing changed

#### Scenario: Server validation
- **WHEN** the server is sent a value that is not a string or null, or a body with other fields
- **THEN** it answers 400 and changes nothing; a longer title is cut to 40 characters, and a blank one is stored as the default

#### Scenario: Not a note
- **WHEN** a title is saved
- **THEN** it is written atomically to the settings file under the data directory and nothing is committed to the notes repository

### Requirement: Compact theme tiles
The system SHALL draw the family tiles in three columns below 1024px and four columns at 1024px and above, with the System / Light / Dark control before the tiles and the explanatory note after them. All tiles SHALL have the same height, a caption SHALL NOT move a neighbouring tile's preview or label, and the selection mark SHALL NOT change any tile's size. When the user's text size leaves a column too narrow for the labels, the grid SHALL use fewer columns rather than clip them.

#### Scenario: Three columns on a phone, four on a desktop
- **WHEN** the tiles are shown at 390px and at 1280px at the default text size
- **THEN** a row holds three tiles at 390px and four at 1280px

#### Scenario: Captions keep the grid aligned
- **WHEN** a row holds a tile with a caption or a two-line label
- **THEN** every tile has the same height and every preview in the row starts at the same position

#### Scenario: Large text
- **WHEN** the text size is 200% at 390px
- **THEN** the grid uses fewer columns, every label is whole and nothing scrolls sideways

### Requirement: Settings on phones
Below 1024px the system SHALL open Settings on a root screen holding, in order: a status card (sync status, last synced time, "Sync now"); a "Display" group (Appearance, Sidebar title); a "Data" group (Sync details, Offline copy); and an "About" group (Version, which opens nothing). The Appearance row SHALL show the family, the Appearance choice and small swatches, and the Sidebar title row the current title.

#### Scenario: Sync first
- **WHEN** Settings is opened at 390px
- **THEN** the status and "Sync now" are visible without scrolling

#### Scenario: Offline
- **WHEN** the device has no connection
- **THEN** the card says so, "Sync now" is disabled and the Sidebar title field is locked

### Requirement: Status card reasons
On a phone, when the sync status is not Saved or writes are disabled, the status card SHALL say why: conflict, not synced, queued, offline, or the server's writes-disabled reason.

#### Scenario: Writes disabled
- **WHEN** the server has no usable deploy key
- **THEN** the card shows "Writes disabled" with the server's reason

### Requirement: Settings sub-screens
Below 1024px, Appearance, Sidebar title, Sync details and Offline copy SHALL be sub-screens at `#/settings/appearance`, `#/settings/sidebar`, `#/settings/sync` and `#/settings/offline`, each with a "Settings" back link and the tab bar kept. An unknown sub-route SHALL show the root.

#### Scenario: Drill in and back
- **WHEN** the user taps a row and then the back link or the browser's Back
- **THEN** that sub-screen opens at its own address and Back returns to the root

#### Scenario: Unknown sub-route
- **WHEN** the address is `#/settings/nothing`
- **THEN** the Settings root is shown

### Requirement: Settings on wide screens
At 1024px and above the system SHALL show Settings as one page with no drill-in, with a sticky section nav (Sync, Appearance, Sidebar, Keyboard shortcuts, Offline, About) that scrolls to sections. `#/settings/<section>` (the four sub-screen names, `shortcuts` and `about`) SHALL scroll to and focus that section. Scrolling SHALL NOT animate under reduced motion, and keyboard order SHALL follow visual order.

#### Scenario: Section nav
- **WHEN** the user chooses a section in the nav
- **THEN** the page scrolls to it and focus moves to that section

#### Scenario: Deep link
- **WHEN** `#/settings/sidebar` is opened at 1280px
- **THEN** the one page is shown, scrolled to the Sidebar section with focus on it

### Requirement: Wide section layouts
On the one page at 1024px and above, the Sync header SHALL hold the status, the last synced time and "Sync now" with the details in two columns; the Appearance header SHALL hold the System / Light / Dark control; the Sidebar title field SHALL be inline; and Offline and About SHALL share a row.

#### Scenario: One page layout
- **WHEN** Settings is opened at 1280px
- **THEN** every section is on the one page in the nav's order, laid out as above

### Requirement: Collapsible sidebar
At 1024px and above the system SHALL let the user hide the sidebar completely with a button and show it again with a visible control on every screen, a note included. The choice SHALL be kept on the device. Below 1024px nothing SHALL change. Keyboard focus SHALL NOT be left in the hidden sidebar.

#### Scenario: Hide and show
- **WHEN** the user presses "Hide sidebar" at 1280px
- **THEN** the sidebar is gone with no rail, focus is on "Show sidebar", and pressing that brings the sidebar back with focus on "Hide sidebar"

#### Scenario: Remembered on the device
- **WHEN** the app is reloaded after the sidebar was hidden
- **THEN** it is still hidden

#### Scenario: A note screen
- **WHEN** a note is open with the sidebar hidden
- **THEN** "Show sidebar" stays visible while scrolling

#### Scenario: Below 1024px
- **WHEN** the stored state is hidden and the app is narrower than 1024px
- **THEN** the screen is as before: tab bar, no show button

### Requirement: Status and search while the sidebar is hidden
While the sidebar is hidden the system SHALL keep the sync status visible, with Conflict, Not synced and N queued still opening their views, and Cmd-K, Ctrl-K and `/` SHALL still open the quick search.

#### Scenario: Queued while hidden
- **WHEN** entries are queued and the sidebar is hidden
- **THEN** "N queued" is shown and opens the queued items

#### Scenario: Search while hidden
- **WHEN** the sidebar is hidden and the user presses Cmd-K or `/`
- **THEN** the quick search opens

### Requirement: Sidebar shortcut
The system SHALL toggle the sidebar with Cmd-\ on Apple platforms and Ctrl-\ elsewhere, also while focus is in the editor or another field. It SHALL do nothing below 1024px, under an open dialog or during IME composition.

#### Scenario: From the editor
- **WHEN** focus is in the note editor and the user presses the shortcut
- **THEN** the sidebar toggles, the text is unchanged and focus stays in the editor

#### Scenario: Ignored
- **WHEN** a dialog is open, an input method is composing, or the app is narrower than 1024px
- **THEN** nothing happens

### Requirement: Navigation shortcuts
At 1024px and above the system SHALL go to Today with Alt+Shift+T and to New note with Alt+Shift+N (Option+Shift on a Mac), matched on the physical key, also while focus is in the editor or another field. It SHALL do nothing under an open dialog, during IME composition or below 1024px.

#### Scenario: From the editor
- **WHEN** focus is in the note editor with unsaved text and the user presses a navigation shortcut
- **THEN** the screen opens and the text is saved or kept exactly as when the sidebar link is clicked

#### Scenario: Ignored
- **WHEN** a dialog is open, an input method is composing, or the app is narrower than 1024px
- **THEN** nothing happens

### Requirement: Keyboard shortcuts section
The wide Settings page SHALL have a "Keyboard shortcuts" section, with its own section nav entry and `#/settings/shortcuts` address, holding the show or hide sidebar, Go to Today and New note shortcuts. Each SHALL be able to be turned off, rebound and reset, stored on the device and not in the server settings file.

#### Scenario: Rebound
- **WHEN** the user records another combination
- **THEN** it acts and the old one no longer does, also after a reload

#### Scenario: Turned off
- **WHEN** a shortcut is turned off
- **THEN** its key does nothing and the links and buttons still work

#### Scenario: Stored sidebar shortcut
- **WHEN** a device already has a custom or turned off sidebar shortcut
- **THEN** it stays as it was

### Requirement: Shortcut combinations are not shared
Recording and reset SHALL refuse a combination without Ctrl, Alt or Cmd, one of another of the three shortcuts, or one the quick search or the editor uses, and SHALL say which. Where a stored combination equals another shortcut's default, the stored one SHALL act and Settings SHALL say the other is blocked.

#### Scenario: Refused
- **WHEN** the user records a combination another shortcut or the app uses
- **THEN** a message names the user of it and the saved shortcut is unchanged
