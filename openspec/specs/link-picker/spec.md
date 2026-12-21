# link-picker Specification

## Purpose

Defines the note picker sheet used to insert org-roam links while editing, so linking to any note takes a few keystrokes and always writes valid org syntax.

## Requirements

### Requirement: Picker sheet
The system SHALL present the picker as a bottom sheet on phones (with a grab handle) and as a popover or dialog on wider screens, containing a search field, type filter chips and a results list.

#### Scenario: Open from the accessory bar
- **WHEN** the user taps insert link
- **THEN** the sheet opens with focus in the search field and the editor selection preserved

### Requirement: Default results
The system SHALL show, before any query, a "Recent and related" list made of recently opened notes, the current note's parent MOC and notes it already links to, and yesterday's journal entry. The parent MOC and yesterday's journal entry SHALL always be listed when they exist (reserved places); recently opened notes, then linked notes, fill the remaining places. The order SHALL be: parent MOC, recently opened (newest first), linked (in text order), yesterday's journal entry. The note being edited is never listed.

#### Scenario: Empty query
- **WHEN** the sheet opens with no query
- **THEN** the list is headed "Recent and related" and shows at most 12 rows, each with a type label and title

#### Scenario: Reserved places
- **WHEN** the note has a parent MOC, yesterday's journal entry exists, and more than 12 notes were opened recently
- **THEN** the list starts with the parent MOC, ends with yesterday's journal entry, and the 10 rows between are the most recently opened notes

### Requirement: Fuzzy search
The system SHALL filter results as the user types by fuzzy match over titles and aliases, ranking exact and prefix matches first, and SHALL show the alias that matched. Typed results SHALL leave out the note being edited; heading nodes (including headings of the note being edited) stay.

#### Scenario: Match through an alias
- **WHEN** the query matches only a note's alias
- **THEN** the row shows the note title with `aka <alias>` beneath it (the same wording as search)

#### Scenario: The note being edited is not offered
- **WHEN** the query matches the title of the note being edited and the title of one of its headings that has its own ID
- **THEN** the heading is listed and the note itself is not

### Requirement: Type filters
The system SHALL offer the chips All, People, MOCs, Notes, Books and Journal, narrowing results to that note type.

#### Scenario: MOC filter
- **WHEN** the user selects MOCs
- **THEN** only notes classified as moc are listed

#### Scenario: Journal days by date text
- **WHEN** the query is an ISO date `YYYY-MM-DD`, a prefix of one with the full year (such as `2026-12`), `today` or `yesterday`
- **THEN** the journal days whose date matches (device-local for `today` and `yesterday`) are listed, under All and under the Journal chip

### Requirement: Insert a link
The system SHALL insert `[[id:<ID>][<description>]]` at the cursor, where the description is the note's title, or the matched alias when the match was through an alias. When text is selected, the link SHALL replace the selection and the selected text SHALL be the description (as Emacs' `org-roam-node-insert` does), and the search SHALL start from the selected text. When the ID lock refuses the insertion, nothing SHALL be inserted and a toast SHALL say "Links can't go in the ID line".

#### Scenario: Insert by title
- **WHEN** the user picks a note titled `Sample Note`
- **THEN** the editor contains `[[id:<ID of that note>][Sample Note]]` at the cursor and the cursor is placed after the link

#### Scenario: Insert by alias
- **WHEN** the user picks a result that matched alias `SN`
- **THEN** the description is `SN`

#### Scenario: Selection becomes the description
- **WHEN** the words `the layout` are selected, the picker is opened and the note `Sample Note` is picked
- **THEN** the search started from `the layout`, and `the layout` is replaced by `[[id:<ID of that note>][the layout]]`

#### Scenario: Cursor in the ID line
- **WHEN** the cursor is in a locked `:ID:` line and a note is picked
- **THEN** the document is unchanged and the toast "Links can't go in the ID line" is shown

#### Scenario: Picker opened by double brackets
- **WHEN** the picker was opened by typing `[[` and a note is chosen
- **THEN** the typed `[[` and query text are replaced by the link, not duplicated

### Requirement: Cancel leaves text untouched
The system SHALL leave the document unchanged when the picker is dismissed.

#### Scenario: Dismiss after typing brackets
- **WHEN** the picker was opened by `[[` and the user dismisses it
- **THEN** the typed `[[` remains as typed text

### Requirement: No match offers creation
The system SHALL, when no note matches the query, offer "Create note “<query>”", which opens the template choice and inserts the link to the new note once created. The system SHALL also offer it below the results when notes match, unless a result's title equals the query (ignoring case).

#### Scenario: Create from the picker
- **WHEN** the user taps the create action and completes note creation
- **THEN** the editor contains an id link to the new note

#### Scenario: Create below the results
- **WHEN** the query `Soil` matches the note `Soil testing`
- **THEN** the results are listed and "Create note “Soil”" is offered below them

#### Scenario: Exact title, no create
- **WHEN** a result's title equals the query, such as `soil testing` for `Soil testing`
- **THEN** "Create note" is not offered

#### Scenario: Offline creation
- **WHEN** the device is offline
- **THEN** the create action is disabled with "Creating notes needs a connection"

### Requirement: Link targets a stable ID
The system SHALL write links by ID only and never by title, so renaming a title in Emacs does not break them.

#### Scenario: Journal target
- **WHEN** the chosen note is a journal day whose ID is its date
- **THEN** the link is written as `[[id:2026-12-09][<journal title>]]`

### Requirement: Insert an external link
The system SHALL treat text in the picker's search field that begins with a URL scheme (`http:`, `https:`, `mailto:`, `tel:`, or any typed `scheme:` followed by a non-space character) as a link target and SHALL offer a "Web link" row above the note results, highlighted so Enter picks it. The row's accessible name SHALL read "Link to <host>" (or "Link the selection to <host>"), without repeating its visible "Link" label. Picking it SHALL insert `[[<url>]]`, or `[[<url>][<text>]]` when text is given, at the cursor and place the cursor after the link. When text is selected, the selected text SHALL be the description and the Text field SHALL NOT be shown. Brackets and trailing backslashes in the URL and description SHALL be escaped as Emacs' `org-link-make-string` does. Note results SHALL still be searched below the row. The search field's placeholder SHALL be "Search notes or paste a link".

#### Scenario: Paste a URL
- **WHEN** the user pastes `https://stables.example.invalid/features` into the picker and picks the "Web link" row
- **THEN** the editor contains `[[https://stables.example.invalid/features]]` at the cursor and the cursor is after it

#### Scenario: URL with text
- **WHEN** the user types `Stables` in the Text field and picks the row for `https://stables.example.invalid`
- **THEN** the editor contains `[[https://stables.example.invalid][Stables]]`

#### Scenario: Selection becomes the description
- **WHEN** the word `Stables` is selected, the picker is opened and `https://stables.example.invalid` is pasted and picked
- **THEN** `Stables` is replaced by `[[https://stables.example.invalid][Stables]]` and no Text field was shown

#### Scenario: Brackets in a URL
- **WHEN** the URL contains `[` or `]`
- **THEN** they are backslash-escaped in the written link and the link parses back to the same URL

#### Scenario: Cursor in the ID line
- **WHEN** the cursor is in a locked `:ID:` line and a web link is picked
- **THEN** the document is unchanged and the toast "Links can't go in the ID line" is shown

#### Scenario: Not a URL
- **WHEN** the query is plain words such as `stables pricing`
- **THEN** no "Web link" row is offered and results are the usual note matches

#### Scenario: Accessible name of the Web link row
- **WHEN** a screen reader reads the "Web link" row for `https://stables.example.invalid`
- **THEN** its name is "Link to stables.example.invalid"

### Requirement: Edit an existing link
When the link action is used with the cursor or selection inside a bracket link (`[[target]]` or `[[target][description]]`, `id:` or external), the system SHALL open an "Edit link" sheet showing the target and the text. Saving SHALL replace only that link's characters. For an `id:` target the target SHALL be shown as the note's title; until the note index has loaded the Target field SHALL be empty with the placeholder "Loading note…" (never the raw `id:` path), and Save SHALL keep the note linked. The user SHALL be able to pick a different note or enter a URL as the new target. "Remove" SHALL replace the link with its description, or with its target when it has none. Cancel SHALL leave the document untouched.

#### Scenario: Edit an external link
- **WHEN** the cursor is inside `[[https://stables.example.invalid][Stables]]`, the target is changed to `https://stables.example.invalid/pricing` and the user saves
- **THEN** the link is `[[https://stables.example.invalid/pricing][Stables]]` and nothing outside it changed

#### Scenario: Retarget to a note
- **WHEN** the user opens Edit link on an external link and picks the note `Sample Note`
- **THEN** the link becomes `[[id:<ID of that note>][<kept text>]]`

#### Scenario: Remove
- **WHEN** the user chooses Remove on `[[https://stables.example.invalid][Stables]]`
- **THEN** the link is replaced by `Stables`

#### Scenario: Cursor outside any link
- **WHEN** the link action is used with the cursor not inside a link
- **THEN** the insert picker opens as before

#### Scenario: Cancel
- **WHEN** the user dismisses Edit link
- **THEN** the document is unchanged

#### Scenario: Target while the index loads
- **WHEN** Edit link opens on an `id:` link before the note index has loaded
- **THEN** the Target field is empty with the placeholder "Loading note…", and saving without touching it keeps `[[id:<ID>]...]` linked
