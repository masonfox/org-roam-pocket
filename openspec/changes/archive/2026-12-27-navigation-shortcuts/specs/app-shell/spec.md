## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Settings on wide screens
At 1024px and above the system SHALL show Settings as one page with no drill-in, with a sticky section nav (Sync, Appearance, Sidebar, Keyboard shortcuts, Offline, About) that scrolls to sections. `#/settings/<section>` (the four sub-screen names, `shortcuts` and `about`) SHALL scroll to and focus that section. Scrolling SHALL NOT animate under reduced motion, and keyboard order SHALL follow visual order.

#### Scenario: Section nav
- **WHEN** the user chooses a section in the nav
- **THEN** the page scrolls to it and focus moves to that section

#### Scenario: Deep link
- **WHEN** `#/settings/sidebar` is opened at 1280px
- **THEN** the one page is shown, scrolled to the Sidebar section with focus on it

## REMOVED Requirements

### Requirement: Sidebar shortcut setting
**Reason**: The setting moves to "Keyboard shortcuts section", with "Shortcut combinations are not shared".
**Migration**: None; the device's stored values are unchanged.
