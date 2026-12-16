# Spec Delta

## Purpose

Defines the Find screen: one search box over titles and aliases with type filters and recents, a full-text mode, and the empty and results states.

## ADDED Requirements

### Requirement: Recent notes by default
The system SHALL show recently opened or edited notes before any query, each row with a type label, the title and one line of meta (relative date plus backlink or note count).

#### Scenario: Opening Find
- **WHEN** the Find tab opens with an empty query
- **THEN** the list is headed "Recent" and shows rows such as `PERSON · Sample Person · Yesterday · 4 backlinks`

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
The system SHALL show, for no matches, one plain sentence ("No titles or aliases match “<query>”"), then the actions "Search full text for “<query>”" and "Create note “<query>”".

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
