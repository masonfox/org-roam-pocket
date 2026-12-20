# app-shell Specification

## Purpose

Defines the navigation shell on phone and desktop, the More tab, shared empty and error states, and installability, with room for later areas such as tasks and agenda without a redesign.

## Requirements

### Requirement: Phone navigation
The system SHALL show a bottom tab bar of Today, Find, New and More on phones, 56px tall plus the safe-area inset, with the "Add to today…" composer and its Add button pinned just above it on Today (see `journal-today`). Phone screens SHALL have no separate title bar: the eyebrow and the display title name the screen, and the status indicator sits on the eyebrow row, the screen's header. (C01, Mason's decision on 2026-12-17; code in conformance batch B3.)

#### Scenario: Notch and home indicator
- **WHEN** the app runs full-screen on a notched iPhone
- **THEN** no control is hidden under the notch or home indicator

#### Scenario: No phone title bar (C01)
- **WHEN** any screen is shown at 390px
- **THEN** no titled bar sits above the content; the eyebrow and the display title name the screen, and the status indicator is on the eyebrow row
- **AND** the indicator stays in the screen's header below 1024px, as `batch10-decision.md:27-28` records

### Requirement: Wide navigation
The system SHALL replace the tab bar with a left sidebar at 1024px and above, holding Today, Find, New note, a Recent list and the sync status, and SHALL leave room for additional sidebar entries.

#### Scenario: Add an area later
- **WHEN** a new top-level area is added in a later change
- **THEN** it appears as one more tab or sidebar entry without altering existing screens

#### Scenario: Sidebar (C37)
- **WHEN** the app is open at 1024px or wider
- **THEN** the sidebar is titled "Notes", then a pill search field ("Search notes…") that opens Find with its field focused (on Find it focuses that field), then the areas with the current one on a sunken pill (More stays, `decision.md:96`; a note screen marks no area, `decision.md:119`), then Recent as one-line titles in the muted UI face with no type label, and at the bottom the sync status, reading "● All changes saved" when idle and the status vocabulary's labels otherwise (Saving, N queued, Conflict, Not synced), with Conflict, Not synced and N queued still opening their views
- **AND** a note screen has no top bar (no "‹ Back" bar with a rule): the sidebar and the browser's Back lead away from it; other screens keep their header with the screen title, and a detail screen its Back. Below 1024px nothing changes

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
The system SHALL use one empty-state component with a plain sentence of why and the next useful action, for Today, Find, MOC lists and Linked-from.

#### Scenario: Empty MOC
- **WHEN** a MOC has no entries
- **THEN** the empty state says the map has no notes yet and offers "Add a note to this map"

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
