# Spec Delta

## Purpose

Defines the note picker sheet used to insert org-roam links while editing, so linking to any note takes a few keystrokes and always writes valid org syntax.

## ADDED Requirements

### Requirement: Picker sheet
The system SHALL present the picker as a bottom sheet on phones (with a grab handle) and as a popover or dialog on wider screens, containing a search field, type filter chips and a results list.

#### Scenario: Open from the accessory bar
- **WHEN** the user taps insert link
- **THEN** the sheet opens with focus in the search field and the editor selection preserved

### Requirement: Default results
The system SHALL show, before any query, a "Recent and related" list made of recently opened notes, the current note's parent MOC and notes it already links to, and yesterday's journal entry.

#### Scenario: Empty query
- **WHEN** the sheet opens with no query
- **THEN** the list is headed "Recent and related" and shows at most 12 rows, each with a type label and title

### Requirement: Fuzzy search
The system SHALL filter results as the user types by fuzzy match over titles and aliases, ranking exact and prefix matches first, and SHALL show the alias that matched.

#### Scenario: Match through an alias
- **WHEN** the query matches only a note's alias
- **THEN** the row shows the note title with `alias: <alias>` beneath it

### Requirement: Type filters
The system SHALL offer the chips All, People, MOCs, Notes, Books and Journal, narrowing results to that note type.

#### Scenario: MOC filter
- **WHEN** the user selects MOCs
- **THEN** only notes classified as moc are listed

### Requirement: Insert a link
The system SHALL insert `[[id:<ID>][<description>]]` at the cursor, where the description is the note's title, or the matched alias when the match was through an alias.

#### Scenario: Insert by title
- **WHEN** the user picks a note titled `Sample Note`
- **THEN** the editor contains `[[id:<ID of that note>][Sample Note]]` at the cursor and the cursor is placed after the link

#### Scenario: Insert by alias
- **WHEN** the user picks a result that matched alias `SN`
- **THEN** the description is `SN`

#### Scenario: Picker opened by double brackets
- **WHEN** the picker was opened by typing `[[` and a note is chosen
- **THEN** the typed `[[` and query text are replaced by the link, not duplicated

### Requirement: Cancel leaves text untouched
The system SHALL leave the document unchanged when the picker is dismissed.

#### Scenario: Dismiss after typing brackets
- **WHEN** the picker was opened by `[[` and the user dismisses it
- **THEN** the typed `[[` remains as typed text

### Requirement: No match offers creation
The system SHALL, when no note matches the query, offer "Create note “<query>”", which opens the template choice and inserts the link to the new note once created.

#### Scenario: Create from the picker
- **WHEN** the user taps the create action and completes note creation
- **THEN** the editor contains an id link to the new note

#### Scenario: Offline creation
- **WHEN** the device is offline
- **THEN** the create action is disabled with "Creating notes needs a connection"

### Requirement: Link targets a stable ID
The system SHALL write links by ID only and never by title, so renaming a title in Emacs does not break them.

#### Scenario: Journal target
- **WHEN** the chosen note is a journal day whose ID is its date
- **THEN** the link is written as `[[id:2026-12-09][<journal title>]]`
