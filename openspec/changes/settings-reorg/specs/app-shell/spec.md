# Spec Delta

## MODIFIED Requirements

### Requirement: Settings tab
The system SHALL provide a Settings tab (at `#/settings`; `#/more`, the address it had as the More tab, SHALL open it) with the theme settings, the sidebar title setting, sync status and details, the offline copy, and app information, laid out as "Settings on phones" and "Settings on wide screens" state. The theme settings SHALL be an Appearance control (System, Light, Dark) and a Theme grid of family tiles. Each tile SHALL preview the half currently in effect, using that theme's real tokens, and the selected tile SHALL be marked by a checkmark and an outline, not by color alone. Sepia's tile SHALL be labelled "Sepia (light only)" and SHALL preview pocket Dark while Dark is in effect.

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

## ADDED Requirements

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
At 1024px and above the system SHALL show Settings as one page with no drill-in, with a sticky section nav (Sync, Appearance, Sidebar, Offline, About) that scrolls to sections. `#/settings/<section>` SHALL scroll to and focus that section. Scrolling SHALL NOT animate under reduced motion, and keyboard order SHALL follow visual order.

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
