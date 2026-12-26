## MODIFIED Requirements

### Requirement: Phone navigation
The system SHALL show a bottom tab bar of Today, Find, New, Tasks and Settings on phones, 56px tall plus the safe-area inset, with Quick Add on Today one tap away above it (a + button on a touch device, else the pinned "Add to today…" composer; `journal-today`). The tabs SHALL share the width equally, each at least 44px by 44px with its label whole, down to 320px. Tasks SHALL open the Tasks area (`tasks`) and use its own icon, a check in a circle drawn with the same stroke as the other tab icons. There SHALL be no Recent tab: recent notes are Find's default list (`search`), and a link or bookmark to `#/recent` SHALL open Find. Phone screens SHALL have no title bar. (C01, 2026-12-17; Recent tab, 2026-12-20, t_d33df9c8, replaced by Tasks, 2026-12-20.)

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
