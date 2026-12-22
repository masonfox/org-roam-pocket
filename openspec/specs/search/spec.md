# search Specification

## Purpose

Defines the Find screen: one search box over titles and aliases with type filters and recents, a full-text mode, and the empty and results states.

## Requirements

### Requirement: Recent notes by default
The system SHALL show recently opened or edited notes before any query, each row with a type label, the title and one line of meta (relative date plus backlink or note count). The list SHALL be the same notes, in the same order, as the sidebar's Recent list, at every screen width. On phones Find's default list is the only place Recent notes are listed (there is no Recent tab).

#### Scenario: Opening Find
- **WHEN** the Find tab opens with an empty query
- **THEN** the list is headed "Recent" and shows rows such as `PERSON · Sample Person · Yesterday · 4 backlinks`

#### Scenario: Same notes as the sidebar
- **WHEN** the app is open at 1024px or wider and Find has an empty query
- **THEN** Find's Recent rows are the same notes, in the same order, as the sidebar's Recent list

#### Scenario: Phone has no other Recent
- **WHEN** a phone user wants a recently opened note
- **THEN** it is in Find's default list, one tap from the Find tab

### Requirement: Title and alias search
The system SHALL search titles and aliases with a fuzzy match as the user types, ranking exact, prefix, word-start and then fuzzy matches.

#### Scenario: Prefix ranks first
- **WHEN** the query is `sam` and notes `Sample Note` and `Seeing Amazing Moments` exist
- **THEN** `Sample Note` ranks above the other

### Requirement: Type filters with counts
The system SHALL show sideways-scrolling chips All, People, MOCs, Notes, Books and Journal, each with its note count, and narrow results to the chosen type.

#### Scenario: MOC filter lists all MOCs
- **WHEN** the user selects MOCs with an empty query
- **THEN** all MOCs are listed A to Z with a header such as `15 maps · A–Z` and `Sort: name`

#### Scenario: Journal days by date text
- **WHEN** the Titles query is an ISO date `YYYY-MM-DD`, a prefix of one with the full year (such as `2026-12`), `today` or `yesterday`
- **THEN** the journal days whose date matches (device-local for `today` and `yesterday`) are listed, under All and under the Journal chip (the same title search as the link picker)

### Requirement: Titles and Full text modes
The system SHALL offer a Titles/Full text switch under the field, defaulting to Titles.

#### Scenario: Switch to full text
- **WHEN** the user taps Full text
- **THEN** the same query searches note bodies

### Requirement: Full-text results
The system SHALL show full-text results grouped by note, each with type label, title, and up to three snippets with the matched words emphasized, ordered by relevance, and SHALL open the note at the matched heading when tapped.

#### Scenario: Snippet shown
- **WHEN** the query `roadmap` matches two notes
- **THEN** two result groups are shown with a snippet each and `roadmap` emphasized in the snippet

#### Scenario: Result count and limit
- **WHEN** a query matches more than 50 notes
- **THEN** the first 50 are shown with a "Show more" action and the total count

### Requirement: Full-text query handling
The system SHALL require at least two characters for full-text search, treat the query as plain words rather than search operators, and skip the property drawer and `#+` keyword lines.

#### Scenario: Query with punctuation
- **WHEN** the query contains quotes or a colon
- **THEN** it is searched as literal words with no error

### Requirement: No results
The system SHALL show, for no matches, one plain sentence ("No titles or aliases match “<query>”") and the hint "Try the full text, or make it a note." (under a type chip when other types match: "Other types have N matches: choose All."), then the actions "Search full text for “<query>”" and "Create note “<query>”". "Create note" SHALL be the primary action and "Search full text" the secondary one, shown first; both are full width. (C24, Mason's decision on 2026-12-17; code in conformance batch B2.)

#### Scenario: Create note is the primary action (C24)
- **WHEN** a Titles query has no matches
- **THEN** "Create note “<query>”" is styled as the primary action and "Search full text for “<query>”" as the secondary one

#### Scenario: Create from search
- **WHEN** the user taps "Create note"
- **THEN** the template chooser opens with the query as the title

#### Scenario: Full text also empty
- **WHEN** full text finds nothing
- **THEN** the message reads "No notes mention “<query>”" with the create action

### Requirement: Search works offline
The system SHALL search titles, aliases and cached full text on the device when offline, and SHALL label results as "From cache" with the cache's age.

#### Scenario: Offline title search
- **WHEN** the device is offline and the user searches a title
- **THEN** cached notes are matched and a "From cache · updated <relative time>" line is shown

### Requirement: Response time
The system SHALL show title-search results within 100 ms of a keystroke for a corpus of about 1,000 notes on the device.

#### Scenario: Typing speed
- **WHEN** the user types one character into the search field
- **THEN** the list updates without waiting on a network request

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

### Requirement: Departures from the design on Find
The system SHALL keep the shipped Find behaviour in each scenario below where it departs from the design document. Each scenario names the finding (see `conformance-decisions.md`), the design page it supersedes, the reason and the decision that records it.

#### Scenario: Segmented Titles and Full text switch (C19, supersedes design p04)
- **WHEN** Find is shown
- **THEN** Titles and Full text are the shared segmented control, where the design draws underline tabs
- **AND** the reason is reuse of the existing `SegmentedControl` component; decision `batch5-decision.md:128`

#### Scenario: Sort label is static (C23, supersedes design p05)
- **WHEN** a type chip with at least one note is selected with an empty query
- **THEN** `Sort: name` is a static muted label, not an action, because name is the only sort offered
- **AND** the reason is that no other sort exists; decisions `batch5-decision.md:85` and `review-decisions-4-7.md:34` (Q14, Keep)
