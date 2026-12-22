## ADDED Requirements

### Requirement: Quick search
The system SHALL offer, at 1024px and wider, a quick search box over the current page: a centered box about 640px wide near the top of a modal layer that dims the page and makes it inert. It SHALL search titles and aliases with the same ranking as Find's Titles mode, and SHALL show Recent (the same notes, in the same order, as the sidebar's Recent list, at most eight) for an empty query. It SHALL show at most eight title rows, headed with the match count (or "Top 8 of N" when there are more), each row Find's own row (type label, title, and "aka <alias>" when an alias matched), and no type chips. The first row SHALL be highlighted when the box opens and after each keystroke; the arrow keys SHALL move the highlight and wrap at both ends; Enter SHALL open the highlighted row's note; a click on a row SHALL open it; the mouse SHALL NOT move the highlight. The last row SHALL be pinned and read "Search full text for “<query>”"; opening it SHALL open Find on Full text with the query. "Create note “<query>”" SHALL be shown, after it, only when no title or alias matches, and opening it SHALL open New with the query as the title (`#/new?title=<query>`); offline it SHALL be disabled and say "Creating notes needs a connection." Offline the box SHALL show "From cache · updated <relative time>" as Find does. Esc, or a click on the dimmed page, SHALL close the box and return focus to the control that had it. The box SHALL always open empty, with no remembered query. A footer SHALL list ↑↓ Navigate, ↵ Open and Esc Close.

#### Scenario: Opens empty on Recent
- **WHEN** the box is opened, even right after it was closed with a query typed
- **THEN** the field is focused and empty, the list is headed "Recent" and shows the sidebar's Recent notes in order, and the first row is highlighted

#### Scenario: Titles and aliases, same ranking as Find
- **WHEN** the query is `compost` (or an alias such as `pat s.`)
- **THEN** the rows are Find's title results in Find's order, an alias match shows "aka <alias>", and no more than eight title rows are shown

#### Scenario: More than eight matches
- **WHEN** a query matches thirty titles
- **THEN** eight rows are shown under "Top 8 of 30", the pinned "Search full text" row follows them, and the announcement says "30 results, showing the top 8"

#### Scenario: Enter opens the highlighted note
- **WHEN** the user types `compost` and presses Enter
- **THEN** the box closes and the first result's note opens

#### Scenario: Arrow keys wrap
- **WHEN** the highlight is on the first row and the user presses ↑
- **THEN** it moves to the last row (Search full text), and ↓ from there returns to the first

#### Scenario: Full text hand-off
- **WHEN** the user types `compost`, moves to "Search full text for “compost”" and presses Enter
- **THEN** Find opens with `compost` in its field and Full text selected, and the address is `#/find`

#### Scenario: Create only when nothing matches
- **WHEN** the query matches no title or alias
- **THEN** "No titles or aliases match “<query>”" is shown with "Search full text" and "Create note", and with any title match there is no Create row

#### Scenario: Create offline
- **WHEN** the device is offline and nothing matches
- **THEN** "Create note" is disabled, says "Creating notes needs a connection.", does nothing on Enter or click, and "From cache · updated <time>" is shown; "Search full text" stays available

#### Scenario: Dismissal returns focus
- **WHEN** the box was opened from the sidebar's search field and the user presses Esc or clicks the dimmed page
- **THEN** the box closes and focus is on the sidebar's search field

#### Scenario: Screen reader
- **WHEN** a screen reader is on and the user types
- **THEN** the field is a combobox that controls one listbox and points at the highlighted option with `aria-activedescendant`, the page behind is inert, Tab stays inside the box, and a polite status line, after typing settles, reads the result count ("Recent notes, 5", "3 results", "No titles or aliases match zzqx. Search full text or create a note.")

#### Scenario: Forced colors and targets
- **WHEN** forced colors are active
- **THEN** the highlighted row is outlined and carries its ↵ mark, and every row and the field are at least 44px tall (rows 56px)

### Requirement: Find takes a query from its address
The system SHALL start Find on a query and mode given in its address: `#/find?q=<query>` for Titles and `#/find?q=<query>&mode=text` for Full text. It SHALL take the query into Find's state and replace the address with `#/find`, so Back and reload do not bring the query back over what was typed since. A missing or blank `q`, or any other `mode`, SHALL leave Find as it is. The query SHALL be cut at 1,000 characters.

#### Scenario: Full text with a query
- **WHEN** the app is opened at `#/find?q=compost&mode=text`
- **THEN** Find shows `compost` in its field with Full text selected, and the address becomes `#/find`

#### Scenario: Plain address
- **WHEN** the app is opened at `#/find` or `#/find?mode=text`
- **THEN** Find opens as it was, with its kept query, mode and chip
