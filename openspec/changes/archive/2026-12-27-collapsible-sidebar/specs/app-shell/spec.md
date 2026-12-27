## ADDED Requirements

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

### Requirement: Sidebar shortcut setting
The wide Settings page SHALL let the user turn the sidebar shortcut off, record another, or reset it to the default, stored on the device and not in the server settings file. Recording SHALL refuse a combination without Ctrl, Alt or Cmd, or one the quick search or the editor already uses.

#### Scenario: Rebound
- **WHEN** the user records another combination
- **THEN** it toggles the sidebar and the default no longer does, also after a reload

#### Scenario: Turned off
- **WHEN** the shortcut is turned off
- **THEN** the key does nothing and the buttons still work

#### Scenario: Refused
- **WHEN** the user records Ctrl-K, a bare letter or an editor shortcut
- **THEN** a message says why and the saved shortcut is unchanged
